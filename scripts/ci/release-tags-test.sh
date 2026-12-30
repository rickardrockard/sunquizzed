#!/usr/bin/env bash
# Tests release-tags.sh, in a repository of its own.
set -euo pipefail
script=$(cd "$(dirname "$0")" && pwd)/release-tags.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
# Nothing of the person's settings, which may sign commits and tags.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com

failed=0
# The image tags that must come out, or none for a refusal, then the version tag.
expect() {
    local wanted=$1 got
    got=$("$script" "$2" main 2> /dev/null | paste -sd ' ') || true
    if [ "$got" != "$wanted" ]; then
        echo "release-tags.sh, for $2: expected '$wanted', got '$got'" >&2
        failed=1
    fi
}
release() {
    git commit -q --allow-empty -m "$1"
    git tag "$1"
}

git init -q -b main
release v1.0.0
expect '1.0.0 1.0 latest' v1.0.0
release v1.0.9
release v1.0.10
expect '1.0.10 1.0 latest' v1.0.10
expect '1.0.9' v1.0.9
release v1.1.0
# An older minor version that is mended after a newer one.
release v1.0.11
expect '1.0.11 1.0' v1.0.11
expect '1.1.0 1.1 latest' v1.1.0
# An annotated tag.
git commit -q --allow-empty -m next
git tag -a -m v2.0.0 v2.0.0
expect '2.0.0 2.0 latest' v2.0.0

git switch -q -c side
release v3.0.0
git switch -q main
expect '' v3.0.0
# And it does not hold the others back.
expect '2.0.0 2.0 latest' v2.0.0

for wrong in v2.1 2.1.0 v2.1.0-rc1 v02.1.0 v2.1.0.1; do
    git tag "$wrong"
    expect '' "$wrong"
done
expect '' v9.9.9

exit "$failed"
