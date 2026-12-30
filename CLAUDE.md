# Sunquizzed

Real-time multiplayer quiz: a host builds a quiz, runs a live session and sets the pace; players join by PIN and nickname and answer at the same time; faster correct answers score more.

## Git is the only memory

Never rely on conversation history or private notes. If the next agent needs to know something, it is in a committed file before you finish. Work that is not pushed does not exist.

| Need | Look in |
|---|---|
| Goal, scope, milestones | `docs/roadmap.md` |
| System design, module boundaries, errors | `docs/architecture.md` |
| Contracts: quizzes and media, accounts, live game | `docs/contracts/` |
| Why a decision was made | `docs/adr/` |
| What to do now | `docs/tasks/`, or run `scripts/project.py status` |
| Questions for the user | `docs/questions.md` |
| How work flows between agents | `docs/process.md` |

Read only what your task needs.

## Rules

- One task, one branch (`task/<id>`), one pull request. Stay inside the task's scope; report other problems instead of fixing them.
- Every behaviour change comes with a test. Never weaken or skip a test to get a green run.
- Report what you ran and what it printed. "Should work" is not a result.
- Look up current library versions and APIs; do not trust memory for them.
- Never commit secrets. Never force-push or rewrite `main`.
- The machine is shared. Use `-p <project>` on every `docker compose` command, your own `FRONTEND_PORT`, scratch directory and image tags; remove only what you created. The Compose projects `quizgame` and `sunquizzed`, the default name in a clone, belong to the user: never touch them or their volumes unless the user asks.
- Unclear requirement: use the documented assumption if there is one. Otherwise stop and report the question to the lead.
- Code, comments, docs and commit messages are in English.

## Instruction budget

Agent instructions are capped by `scripts/limits.json` and checked by `scripts/project.py check` at session start, on commit and in CI. Over the limit: shorten or remove instructions. Only the user may approve a higher limit. Prefer a test, linter rule or script over a new instruction.
