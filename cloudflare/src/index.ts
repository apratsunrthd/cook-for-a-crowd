import { Container, getContainer } from "@cloudflare/containers";

interface Env {
  COOK_CONTAINER: DurableObjectNamespace<CookContainer>;
  SNAPSHOTS: R2Bucket;
  WORKER_ORIGIN: string;
  SITE_PASSWORD: string;
  COOKIE_SECRET: string;
  INTERNAL_TOKEN: string;
}

const COOKIE = "cfc_session";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const SNAPSHOT_KEY = "snapshots/latest.sqlite";

export class CookContainer extends Container<Env> {
  defaultPort = 3000;
  // Data survives sleep (snapshots live in R2), so let it sleep when idle.
  sleepAfter = "2h";

  constructor(ctx: DurableObjectState<{}>, env: Env) {
    super(ctx, env);
    this.envVars = {
      WORKER_ORIGIN: env.WORKER_ORIGIN,
      INTERNAL_TOKEN: env.INTERNAL_TOKEN,
    };
  }
}

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison (via fixed-length HMACs of both sides). */
async function safeEqual(secret: string, a: string, b: string): Promise<boolean> {
  const [ha, hb] = await Promise.all([hmacHex(secret, a), hmacHex(secret, b)]);
  return crypto.subtle.timingSafeEqual(enc.encode(ha), enc.encode(hb));
}

async function makeSession(env: Env): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  return `${exp}.${await hmacHex(env.COOKIE_SECRET, `session:${exp}`)}`;
}

async function hasValidSession(request: Request, env: Env): Promise<boolean> {
  const cookie = request.headers.get("Cookie") ?? "";
  const match = cookie.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!match) return false;
  const [expStr, sig] = match.slice(COOKIE.length + 1).split(".");
  const exp = Number(expStr);
  if (!sig || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  return safeEqual(env.COOKIE_SECRET, sig, await hmacHex(env.COOKIE_SECRET, `session:${exp}`));
}

function safeNext(raw: string | null): string {
  // Only same-site paths -- never an absolute or protocol-relative URL.
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/\\") ? raw : "/";
}

function loginPage(next: string, error: boolean): Response {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Cook for a Crowd</title>
<style>
body{font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;background:#f6f5f2;color:#1b1b1b}
form{background:#fff;padding:2rem;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.08);width:min(92vw,320px)}
h1{font-size:1.25rem;margin:0 0 1rem}input,button{width:100%;box-sizing:border-box;padding:.65rem .75rem;font-size:1rem;border-radius:8px}
input{border:1px solid #bbb;margin-bottom:.75rem}button{border:0;background:#1b1b1b;color:#fff;cursor:pointer}
.err{color:#b00020;font-size:.9rem;margin:0 0 .75rem}
</style></head><body>
<form method="post" action="/__login">
<h1>🍲 Cook for a Crowd</h1>
${error ? '<p class="err">Wrong password.</p>' : ""}
<input type="hidden" name="next" value="${esc(next)}">
<input type="password" name="password" placeholder="Password" autocomplete="current-password" autofocus required>
<button type="submit">Enter</button>
</form></body></html>`;
  return new Response(html, {
    status: error ? 401 : 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleSnapshot(request: Request, env: Env): Promise<Response> {
  const auth = request.headers.get("Authorization") ?? "";
  if (!(await safeEqual(env.COOKIE_SECRET, auth, `Bearer ${env.INTERNAL_TOKEN}`))) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (request.method === "GET") {
    const obj = await env.SNAPSHOTS.get(SNAPSHOT_KEY);
    return obj ? new Response(obj.body, { headers: { "Content-Type": "application/octet-stream" } }) : new Response("none", { status: 404 });
  }
  if (request.method === "PUT") {
    const body = await request.arrayBuffer();
    // A SQLite file always starts with this 16-byte header -- refuse anything else.
    if (new TextDecoder().decode(body.slice(0, 15)) !== "SQLite format 3") {
      return new Response("Not a SQLite file", { status: 400 });
    }
    await env.SNAPSHOTS.put(SNAPSHOT_KEY, body);
    // One extra copy per hour, so a bad edit can be rolled back.
    const hour = new Date().toISOString().slice(0, 13);
    await env.SNAPSHOTS.put(`snapshots/hourly/${hour}.sqlite`, body);
    return new Response("ok");
  }
  return new Response("Method not allowed", { status: 405 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/__snapshot") return handleSnapshot(request, env);

    if (url.pathname === "/__login") {
      if (request.method === "POST") {
        const form = await request.formData();
        const next = safeNext(String(form.get("next") ?? "/"));
        if (await safeEqual(env.COOKIE_SECRET, String(form.get("password") ?? ""), env.SITE_PASSWORD)) {
          return new Response(null, {
            status: 303,
            headers: {
              Location: next,
              "Set-Cookie": `${COOKIE}=${await makeSession(env)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
            },
          });
        }
        await new Promise((r) => setTimeout(r, 1000)); // slow down guessing
        return loginPage(next, true);
      }
      return loginPage(safeNext(url.searchParams.get("next")), false);
    }

    if (url.pathname === "/__logout") {
      return new Response(null, {
        status: 303,
        headers: { Location: "/__login", "Set-Cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` },
      });
    }

    if (!(await hasValidSession(request, env))) {
      const next = encodeURIComponent(url.pathname + url.search);
      return new Response(null, { status: 303, headers: { Location: `/__login?next=${next}` } });
    }

    // One named instance, always: the app is a single-writer SQLite database.
    const container = getContainer(env.COOK_CONTAINER, "main");
    // Wakes it if asleep (restoring the database from R2 first) and waits
    // until the app is actually listening; a no-op when it's already up.
    await container.startAndWaitForPorts({
      ports: [3000],
      cancellationOptions: { instanceGetTimeoutMS: 60_000, portReadyTimeoutMS: 120_000 },
    });
    return container.fetch(request);
  },
} satisfies ExportedHandler<Env>;
