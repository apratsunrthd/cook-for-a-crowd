# Cloudflare Containers image for Cook for a Crowd. Build context is this
# folder after ./prepare-build.sh has staged the already-built app into
# ./build -- so nothing here touches the network (see prepare-build.sh).
# Same runtime as the repo-root Dockerfile (Debian slim / Node 22 -- see its
# comments for why), with cf-sidecar.mjs as the entrypoint: it restores the
# SQLite file from R2 (via the Worker) before the server starts and backs it
# up every few seconds while it runs.
ARG NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim
# (Google's mirror of the official Docker Hub image -- Docker Hub rate-limits
# anonymous pulls from shared build machines.)
FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs
COPY --chown=nextjs:nodejs build/ ./
COPY --chown=nextjs:nodejs cf-sidecar.mjs ./cf-sidecar.mjs
RUN mkdir -p /app/data && chown nextjs:nodejs /app/data
USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "cf-sidecar.mjs"]
