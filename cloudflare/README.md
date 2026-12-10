# Cloudflare deployment

A Worker (`src/index.ts`) sits in front of the app running as a Cloudflare
Container. It provides:

- a **password page** (cookie session, 30 days) -- everything is behind it;
- **database persistence**: the app keeps one SQLite file, and a container's
  disk is wiped on restart, so `cf-sidecar.mjs` (the container entrypoint)
  restores the file from the R2 bucket `cook-for-a-crowd-data` at start and
  uploads a snapshot every ~8 s while the data is changing (plus an hourly
  copy under `snapshots/hourly/`).

## Deploy / update

```bash
cd cloudflare
npm install
./prepare-build.sh      # builds the app here and stages it in ./build
npx wrangler deploy     # builds the image from ./build, pushes, deploys
```

First time only -- create the bucket and set the three secrets (never
commit them):

```bash
npx wrangler r2 bucket create cook-for-a-crowd-data
npx wrangler secret put SITE_PASSWORD   # the password for the login page
npx wrangler secret put COOKIE_SECRET   # any long random string
npx wrangler secret put INTERNAL_TOKEN  # any long random string
```

Change the password later by re-running `secret put SITE_PASSWORD`.

## Notes

- One container instance only (`max_instances: 1`): the app is a
  single-writer SQLite database. It sleeps after 2 h idle; the next visit
  wakes it in ~20 s with the data restored.
- The image is built from the output of `prepare-build.sh` instead of
  running `npm ci` inside Docker, so the image build needs no network.
- The base image is pulled from Google's mirror of the official Node image
  because Docker Hub rate-limits anonymous pulls from shared machines.
- Roll back a bad edit by copying an object from `snapshots/hourly/` over
  `snapshots/latest.sqlite` and restarting the container.
- **Don't edit data while a deploy is rolling out.** For a few minutes a
  redeploy starts the new container while the old one is still serving. The
  new one restores from the latest backup at *its* start, so any edit made
  after that point on the old one is not in the new one's copy (seen once:
  two edits made mid-rollout were lost). Deploy when nobody is editing, and
  check `GET /accounts/<id>/containers/applications` shows
  `active_rollout_id: null` before making changes.
- **Addresses:** the app is served at `cook-for-a-crowd.bradlumley.com`
  (custom domain) and `cook-for-a-crowd.apratsunrthd.workers.dev`. Keep
  `"workers_dev": true` in `wrangler.jsonc`: wrangler turns workers.dev off
  whenever `routes` is set, and the container's backup/restore calls go to
  the workers.dev address in `WORKER_ORIGIN`. Worker-only changes can be
  deployed without touching the container (and its rollout caveat above) via
  `npx wrangler deploy --containers-rollout=none`.

