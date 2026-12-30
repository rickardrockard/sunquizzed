#!/usr/bin/env bash
# Prints "passed=true" if the checks have passed for the commit, so that publish.yml does not run them
# again, and "passed=false" if not. Reads what GitHub's API lists as the runs of ci.yml.
#
# Only a run for a pull request or by hand tests: one for a push to main only writes caches. A draft's
# run is skipped, and says nothing. Of the others, the newest one counts.
set -euo pipefail

commit=${1:?usage: checks-passed.sh <commit> < runs.json}
passed=$(jq --arg commit "$commit" '
    [.workflow_runs[]
        | select(.head_sha == $commit and .status == "completed")
        | select(.event == "pull_request" or .event == "workflow_dispatch")
        | select(.conclusion != "skipped" and .conclusion != "cancelled")]
    | sort_by(.created_at) | last | .conclusion == "success"')
echo "passed=$passed"
