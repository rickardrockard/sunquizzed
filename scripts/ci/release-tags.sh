#!/usr/bin/env bash
# Prints the image tags for a version tag, one per line: 1.2.3, then 1.2 if no newer 1.2.x has been
# tagged, and latest if no newer version has. Fails, and prints none, if the tag is not v1.2.3 or is
# not on main, the second argument. Only the tags on main count. For publish.yml.
set -euo pipefail

tag=${1:?usage: release-tags.sh <tag> <main>} main=${2:?usage: release-tags.sh <tag> <main>}
number='(0|[1-9][0-9]*)'
pattern="^v$number\.$number\.$number\$"

fail() {
    echo "ERROR: $*" >&2
    exit 1
}

[[ $tag =~ $pattern ]] || fail "'$tag' is not a version tag such as v1.2.3"
minor=v${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.
git merge-base --is-ancestor "refs/tags/$tag" "$main" || fail "$tag is not on main"

versions=$(git tag --merged "$main" | grep -E "$pattern" | sort -V)
echo "${tag#v}"
if [ "$(grep -F "$minor" <<< "$versions" | tail -n 1)" = "$tag" ]; then
    minor=${minor#v}
    echo "${minor%.}"
fi
if [ "$(tail -n 1 <<< "$versions")" = "$tag" ]; then
    echo latest
fi
