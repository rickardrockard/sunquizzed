# 0001: Git is the only project memory

Status: accepted (2026-12-26; git as memory and the merge policy were set by the user, task files instead of issues by the designer)

## Context

Agents start without shared history. Private notes and conversations are invisible to other agents and to the user.

## Decision

- Everything needed to continue is a committed file. Claude Code's auto memory is turned off for this project.
- Tasks are files in `docs/tasks/`, not GitHub issues, so plan and code change in the same commit.
- Progress is derived, not written down: a task is in progress when its branch exists on the remote, and done when its merged file says so.
- Agents merge reviewed task pull requests. The user approves milestones, scope, architecture and instruction limits.

## Consequences

- No status document can go stale.
- Work must be pushed early to be visible.
- GitHub is used for pull requests and CI only.
