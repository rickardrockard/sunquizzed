#!/usr/bin/env bash
# Tests publish-version.sh and checks-passed.sh, the choices of publish.yml.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
# Nothing of the person's settings, which may sign commits and tags.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com
git init -q -b main
git commit -q --allow-empty -m one
git tag v1.2.3
commit=$(git rev-parse HEAD)
short=${commit:0:7}
failed=0

expect() {
    local what=$1 wanted=$2 got=$3
    if [ "$got" != "$wanted" ]; then
        echo "$what: expected '$wanted', got '$got'" >&2
        failed=1
    fi
}

# version <event> <ref name> <choice>
version() {
    GITHUB_EVENT_NAME=$1 GITHUB_REF_NAME=$2 GITHUB_SHA=$commit WHAT=$3 "$here/publish-version.sh"
}

# A test version has these two tags only, whatever its branch is called.
preview="test version, commit $short"$'\n'"preview"$'\n'"preview-$short"
for branch in main latest 1.2 1.2.3 v1.2.3 v9.9.9 preview "task/M1-01"; do
    git checkout -q -B "$branch"
    for choice in preview try-preview; do
        expect "$choice of the branch $branch" "$preview" "$(version workflow_dispatch "$branch" "$choice")"
    done
done

# A version tag, and a run that only tries, are as before.
git update-ref refs/remotes/origin/main HEAD
expect "a version tag" $'1.2.3\n1.2.3\n1.2\nlatest' "$(version push v1.2.3 '')"
expect "a try" $'0.0.0\n0.0.0\n0.0' "$(version workflow_dispatch main try)"

# passed <runs>: each as "event conclusion", oldest first.
passed() {
    local run event conclusion day=0 runs=()
    for run in "$@"; do
        read -r event conclusion <<< "$run"
        day=$((day + 1))
        runs+=("{\"head_sha\":\"$commit\",\"status\":\"completed\",\"event\":\"$event\",\"conclusion\":\"$conclusion\",\"created_at\":\"2000-01-0$day\"}")
    done
    local IFS=,
    echo "{\"workflow_runs\":[${runs[*]}]}" | "$here/checks-passed.sh" "$commit"
}
expect "no run" passed=false "$(passed)"
expect "a pull request's" passed=true "$(passed 'pull_request success')"
expect "one by hand" passed=true "$(passed 'workflow_dispatch success')"
expect "a push to main, which tests nothing" passed=false "$(passed 'push success')"
expect "a draft's" passed=false "$(passed 'pull_request skipped')"
expect "a failed one" passed=false "$(passed 'pull_request failure')"
expect "failed since it passed" passed=false "$(passed 'pull_request success' 'workflow_dispatch failure')"
expect "passed since it failed" passed=true "$(passed 'pull_request failure' 'pull_request success')"
expect "skipped since it passed" passed=true "$(passed 'pull_request success' 'pull_request skipped')"
other='{"workflow_runs":[{"head_sha":"0000","status":"completed","event":"pull_request","conclusion":"success"}]}'
expect "another commit's" passed=false "$("$here/checks-passed.sh" "$commit" <<< "$other")"

exit "$failed"
