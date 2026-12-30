#!/usr/bin/env bash
# For publish.yml: prints the version that the image reports, then the image's tags, one per line.
# It reads GITHUB_EVENT_NAME, GITHUB_REF_NAME, GITHUB_SHA and WHAT, the choice of a run by hand.
#
# A test version ("preview" or "try-preview") is tagged from its commit alone: whatever the branch is
# called, it cannot move "latest", "1.2" or a version.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)

case ${WHAT-} in
    preview | try-preview)
        [[ $GITHUB_SHA =~ ^[0-9a-f]{40}$ ]] || { echo "ERROR: '$GITHUB_SHA' is not a commit" >&2; exit 1; }
        commit=${GITHUB_SHA:0:7}
        printf '%s\n' "test version, commit $commit" preview "preview-$commit"
        exit
        ;;
esac
if [ "$GITHUB_EVENT_NAME" = push ]; then
    tag=$GITHUB_REF_NAME main=origin/main
else
    # A tag of this run only, which is not pushed.
    tag=v0.0.0 main=HEAD
    git tag --force "$tag" > /dev/null
fi
tags=$("$here/release-tags.sh" "$tag" "$main")
printf '%s\n' "${tag#v}" "$tags"
