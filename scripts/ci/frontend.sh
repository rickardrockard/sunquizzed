#!/usr/bin/env bash
# Job "frontend" of ci.yml: the command in frontend/README.md, with the npm cache kept.
# With --cache-only, it only fills the cache.
set -euo pipefail
cd "$(dirname "$0")/../../frontend"

name=${COMPOSE_PROJECT_NAME:-ci-$$}-node
commands='npm ci && npm run build && npm run lint && npm test'
[ "${1:-}" != --cache-only ] || commands='npm ci'

trap 'docker rm --force "$name" > /dev/null 2>&1 || true' EXIT
trap 'exit 1' INT TERM

mkdir -p "$HOME/.npm"
docker run --rm --init --name "$name" -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/app" -w /app \
    -v "$PWD/../backend/src/main/resources:/backend/src/main/resources:ro" \
    -v "$PWD/../scripts/flags:/scripts/flags:ro" \
    -v "$HOME/.npm:/tmp/.npm" \
    node:26.15.1-trixie-slim \
    sh -c "$commands"
