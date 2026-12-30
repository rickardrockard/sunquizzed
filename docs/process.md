# How work flows

The lead runs this. Other agents need only their task file and `CLAUDE.md`.

## Plan

1. The roadmap holds milestones. Only the current one has task files; later ones stay coarse.
2. A task fits one agent session and one reviewable pull request. Copy `docs/tasks/TEMPLATE.md`. Acceptance criteria must be checkable by someone who did not write the code.
3. The lead may push `docs/` directly to `main`. All else goes through a pull request.

## Build

1. Pick `ready` tasks from `scripts/project.py status`. Run at most 5 agents in parallel, never two on the same files.
2. Start the agent named in the task's `role`, giving it the task id. It works in its own worktree:
   - start: `git fetch && git switch -c task/<id> origin/main`, then push the empty branch at once to claim the task
   - continue: `git switch --detach origin/task/<id>`, and push with `git push origin HEAD:task/<id>`
3. The agent sets `status: done` and fills in `Outcome` in the task file, in the same pull request.

## Review and merge

1. Authors run only the checks their change can affect. By size:
   - **Small and low risk:** the lead reads the diff and merges. Never for login, accounts, stored data or points.
   - **Otherwise** `reviewer`, never the author, runs what the change can affect (`scripts/ci-local.sh --affected`), with current `main` in it. For large changes that is all of CI.
2. Look hardest at login, accounts, stored data, scoring, live games and their screens. Elsewhere, criteria and correctness of the diff are enough.
3. Look for reasonable risks and flaws. Thoroughness has no value in itself: a proposed change must add value. **To send a task back, give a good reason:** what goes wrong in ordinary use, how likely it is, what harm it does, and why the fix is worth its cost. All else goes in `docs/backlog.md`, where the user chooses.
4. The lead weighs the reason, and may merge anyway. Only a large or risky correction goes back to the reviewer. After 3 rounds, rethink the task or ask the user.
5. Approved and green means merge, without polishing: `gh pr merge <n> --squash`, then `git push origin --delete task/<id>`. Never use `--admin`: it bypasses the checks.
6. Never hold work for Swedish texts: the user sees new ones once per milestone.

## Until the repository is public: tests run locally

GitHub's checks are off. The reviewer runs `scripts/ci-local.sh` in the background. The lead then follows "Turn GitHub's checks on" in `docs/backlog.md` and removes this section.

## Close a milestone

1. `tester` verifies the "done when" line on a clean checkout, in one full test, and all of CI runs on `main`. After fixes, repeat what failed, and one clean start.
2. Prune instructions that no agent needed, a tool enforces, or are outdated.
3. Demonstrate the result and new Swedish texts to the user. Do not start the next milestone without approval.
4. Delete the finished task files, update the roadmap, and split the next milestone into tasks, in independent tracks where possible, their interface agreed first.

Version: `git fetch && git push origin origin/main:refs/tags/v1.2.3`.

## The user decides

Scope, milestone order, architecture decisions that are hard to reverse, instruction limits, new paid or external services, and anything in `docs/questions.md`.
