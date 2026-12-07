# Cloudflare Containers build of Cook for a Crowd. Same app image as the
# repo-root Dockerfile (see its comments for why Debian slim / Node 22), plus
# cf-sidecar.mjs as the entrypoint: it restores the SQLite file from R2
# (through the Worker) before the server starts, and backs it up every few
# seconds while it runs. Built with the repo root as the context.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV DOCKER_BUILD=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/lib/migrations ./lib/migrations
COPY --chown=nextjs:nodejs cloudflare/cf-sidecar.mjs ./cf-sidecar.mjs
RUN mkdir -p /app/data && chown nextjs:nodejs /app/data
USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "cf-sidecar.mjs"]
