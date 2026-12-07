// Container entrypoint for the Cloudflare deployment.
//
// A Cloudflare container's disk is wiped whenever the container restarts
// or sleeps, but this app keeps everything in one SQLite file. So:
//   1. before the server starts, restore the latest snapshot from R2
//      (fetched through the Worker, which owns the R2 binding);
//   2. while it runs, upload a consistent snapshot every few seconds
//      whenever the database has changed;
//   3. on SIGTERM, upload a final snapshot, then stop the server.
// Safety rule: never run (and therefore never upload) on an empty database
// unless the Worker positively said "no snapshot exists" (404). A network
// failure while restoring exits non-zero instead, so a good snapshot can
// never be overwritten by a blank one.
import fs from "node:fs";
import { spawn } from "node:child_process";
import Database from "better-sqlite3";

const ORIGIN = process.env.WORKER_ORIGIN;
const TOKEN = process.env.INTERNAL_TOKEN;
const DB = "/app/data/cook-for-a-crowd.sqlite";
const TMP = "/tmp/snapshot.sqlite";
const SYNC_EVERY_MS = 8000;
const headers = { Authorization: `Bearer ${TOKEN}` };

if (!ORIGIN || !TOKEN) {
  console.error("[sidecar] WORKER_ORIGIN and INTERNAL_TOKEN must be set");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function restore() {
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(`${ORIGIN}/__snapshot`, { headers });
      if (res.status === 404) {
        console.log("[sidecar] no snapshot yet; starting with a fresh database");
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(DB, Buffer.from(await res.arrayBuffer()));
      console.log("[sidecar] restored snapshot");
      return;
    } catch (err) {
      console.error(`[sidecar] restore attempt ${attempt} failed: ${err.message}`);
      await sleep(2000 * attempt);
    }
  }
  console.error("[sidecar] could not restore the snapshot; refusing to start on an empty database");
  process.exit(1);
}

function signature() {
  return ["", "-wal"]
    .map((suffix) => {
      try {
        const st = fs.statSync(DB + suffix);
        return `${st.mtimeMs}:${st.size}`;
      } catch {
        return "none";
      }
    })
    .join("|");
}

let lastUploaded = signature();
let syncing = false;

async function backup() {
  if (syncing) return;
  const before = signature();
  if (before === lastUploaded || !fs.existsSync(DB)) return;
  syncing = true;
  try {
    const db = new Database(DB);
    try {
      await db.backup(TMP);
    } finally {
      db.close();
    }
    const res = await fetch(`${ORIGIN}/__snapshot`, { method: "PUT", headers, body: fs.readFileSync(TMP) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    lastUploaded = before;
  } catch (err) {
    console.error(`[sidecar] backup failed (will retry): ${err.message}`);
  } finally {
    syncing = false;
  }
}

await restore();
lastUploaded = signature();

const server = spawn("node", ["server.js"], { stdio: "inherit" });
server.on("exit", (code) => process.exit(code ?? 1));

const timer = setInterval(backup, SYNC_EVERY_MS);

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, async () => {
    clearInterval(timer);
    lastUploaded = "";
    await backup();
    server.kill("SIGTERM");
    setTimeout(() => process.exit(0), 3000);
  });
}
