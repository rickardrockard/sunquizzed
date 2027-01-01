#!/usr/bin/env bash
# Reads changed paths, one per line, and prints for each job of ci.yml whether they can affect it,
# as "job=true" or "job=false". A path that is not listed here affects every job. The argument is
# the event of the workflow: a push to main runs only the jobs that write caches.
set -euo pipefail

backend=false frontend=false stack=false images=false hosting=false
while IFS= read -r path; do
    case $path in
        # Markdown too: the job "images" compares these folders with Keycloak's copies.
        frontend/src/theme/*) frontend=true stack=true ;;
        keycloak/themes/*) stack=true ;;
        # "prettier --check" of the job "frontend" reads it.
        frontend/*.md) frontend=true ;;
        # Nothing that is built or tested. The job "check" always runs.
        docs/* | *.md | .claude/* | .githooks/* | .gitignore | start | scripts/project.py | scripts/limits.json | \
            .github/dependabot.yml | .github/workflows/scan.yml | scripts/ci/versions.sh | \
            scripts/ci/actions-test.sh) ;;
        # The editor of quizzes and question types: no test behind the proxy or of login opens it.
        frontend/src/app/quizzes/editor/* | frontend/src/app/quizzes/types/* | \
            frontend/src/app/quizzes/quiz-page.ts) frontend=true images=true ;;
        # The frontend's tests read the built-in types, the ready-made quizzes, the map and the flags.
        backend/src/main/resources/db/migration/* | backend/src/main/resources/ready-quizzes/* | \
            backend/src/main/resources/map/* | backend/src/main/resources/flags.json)
            backend=true frontend=true stack=true ;;
        # Not in the image.
        backend/src/test/*) backend=true ;;
        backend/*) backend=true stack=true ;;
        hosting/* | .dockerignore) hosting=true ;;
        frontend/*) frontend=true stack=true ;;
        keycloak/* | e2e/* | compose.yaml) stack=true ;;
        # e2e/keycloak-test.sh runs them.
        scripts/stack.sh | scripts/backup.sh | scripts/restore.sh) stack=true ;;
        *) backend=true frontend=true stack=true ;;
    esac
done

# images, proxy and keycloak start the whole stack, and hosting the app without Compose.
[ "$stack" = false ] || images=true
# The one image holds what the stack's frontend and backend do, and takes Keycloak's files.
[ "$stack" = false ] || hosting=true
proxy=$stack keycloak=$stack
# Pull requests can read the caches of main only. proxy, keycloak and hosting write none.
[ "${1:-}" != push ] || proxy=false keycloak=false hosting=false
printf '%s\n' "backend=$backend" "frontend=$frontend" "images=$images" "proxy=$proxy" "keycloak=$keycloak" \
    "hosting=$hosting"
