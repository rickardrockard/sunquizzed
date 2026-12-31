#!/usr/bin/env bash
# Tests which actions "scripts/project.py check" takes as pinned.
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHONDONTWRITEBYTECODE=1 python3 - <<'END'
from project import unpinned_actions

commit = "3d3c42e5aac5ba805825da76410c181273ba90b1"
workflow = f"""
    uses: ./.github/workflows/ci.yml
      - uses: actions/checkout@{commit} # v7.0.1
      - uses: "docker://alpine@sha256:{'a' * 64}"
      - uses: actions/checkout@v7
      - name: A step
        uses: 'owner/action@main'
      - uses: owner/short@3d3c42e
      - uses: docker://alpine:3
      # uses: owner/comment@v1
"""
found = unpinned_actions(workflow)
expected = ["actions/checkout@v7", "owner/action@main", "owner/short@3d3c42e", "docker://alpine:3"]
assert found == expected, found
END
