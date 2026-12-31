#!/usr/bin/env bash
# Job "check" of ci.yml: the project's limits, and the choice of which jobs a change needs.
set -euo pipefail
cd "$(dirname "$0")/../.."

scripts/project.py check
scripts/ci/actions-test.sh
scripts/favicon.py --check
scripts/ci/affected-test.sh
scripts/ci/release-tags-test.sh
scripts/ci/publish-test.sh
scripts/ci/versions.sh
