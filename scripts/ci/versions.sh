#!/usr/bin/env bash
# The versions that Dependabot does not see, in the guides and the backend's tests, against those
# that it updates. A guide must name the Keycloak that the app's extension is built against, so that
# fails; a PostgreSQL that is behind is only told.
set -euo pipefail
cd "$(dirname "$0")/../.."

keycloak='quay\.io/keycloak/keycloak:[0-9][0-9.]*'
postgres='postgres:[0-9]+\.[0-9]+-[a-z]+'
built=$(grep -oh "$keycloak" hosting/Dockerfile | head -n 1)
stack=$(grep -ohE "$postgres" compose.yaml | head -n 1)
[ -n "$built" ] && [ -n "$stack" ] || { echo "ERROR: cannot read the versions" >&2; exit 1; }

# The files with $1 that say other than $2, as "file:line:version".
others() {
    local pattern=$1 version=$2
    shift 2
    grep -rnoE "$pattern" "$@" | grep -v ":$version\$" || true
}

wrong=$(others "$keycloak" "$built" keycloak/Dockerfile hosting/Dockerfile docs/going-online.md docs/examples)
behind=$(others "$postgres" "$stack" docs/going-online.md docs/examples e2e/https-proxy/Dockerfile \
    backend/src/test/java)
if [ -n "$behind" ]; then
    while IFS=: read -r file line version; do
        echo "::warning file=$file,line=$line::$version here, $stack in compose.yaml"
    done <<< "$behind"
fi
if [ -n "$wrong" ]; then
    echo "ERROR: these must name $built, as hosting/Dockerfile does:" >&2
    echo "$wrong" >&2
    exit 1
fi
