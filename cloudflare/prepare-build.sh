#!/usr/bin/env bash
# Builds the app on THIS machine and stages just the runtime output into
# cloudflare/build/, which is the Docker build context for the container.
# The image itself then only COPYs files -- no npm/network inside the
# image build (which matters on machines whose HTTPS goes through a
# TLS-inspecting proxy that a fresh build container wouldn't trust).
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf .next cloudflare/build
npm ci
DOCKER_BUILD=1 npm run build
mkdir -p cloudflare/build/lib cloudflare/build/.next
cp -R .next/standalone/. cloudflare/build/
cp -R .next/static cloudflare/build/.next/static
cp -R public cloudflare/build/public
cp -R lib/migrations cloudflare/build/lib/migrations
rm -rf cloudflare/build/data  # file tracing copies the local dev database in; never ship it
mkdir -p cloudflare/build/data
echo "staged $(du -sh cloudflare/build | cut -f1) in cloudflare/build"
