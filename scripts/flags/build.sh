#!/bin/sh
# Makes the pictures of the flags, frontend/public/media/<uuid>.webp, and their list,
# backend/src/main/resources/flags.json. The same sources and tools give the same files. Needs Docker.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$here/../..
mkdir -p "$root/frontend/public/media"

# sharp (Apache-2.0), with librsvg and libwebp, is only a tool: package-lock.json pins them.
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$here:/flags:ro" -v "$root/frontend/public/media:/media" \
    -v "$root/backend/src/main/resources:/resources" \
    node:26.15.1-trixie-slim sh -euc '
        mkdir /tmp/tool
        cp /flags/package.json /flags/package-lock.json /flags/build.mjs /tmp/tool
        cd /tmp/tool
        npm ci --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error >/dev/null
        node build.mjs /flags/commons.txt /resources /media'
