# 0014: Timing belongs to the quiz and the question

Status: accepted when merged (2026-12-29). Replaces the type's `speed` in [ADR 0007](0007-judging-and-speed.md)

## Context

The user decided on 2026-12-29 that a quiz has a default timing, which single questions may override, with three choices: a time limit with a bonus for speed, a time limit without it, and no time limit. ADR 0007 put speed in the question type.

## Decision

**One value,** `timing`: `speed`, `limit` or `none`. `quiz.timing` is never null. `question.timing` is null while the question follows the quiz, so a changed default reaches it at once. Such a change raises the quiz's version. A game copies the resolved value at its start.

**Both times stay required,** also with `none`, as the default may change back. Without a clock, the reading time is skipped (user, 2026-12-29).

**Points:** without the bonus, the speed factor of ADR 0007 is 1. Judging does not know the timing, so any question type can have any. An answer judged later is still timed by its arrival.

**Closing without a time limit:** when all who are `playing` have answered, connected or not, or when the host goes on. With a limit, only connected players are waited for.

**Migration:** one adds both columns, `speed` for every quiz and null for every question, each with a `CHECK`. The stored JSON and its `format` stay.

## Alternatives

- **Speed in the question type** needs a copy of each type per timing, and a type cannot follow a quiz.
- **Copying the default into new questions** is simplest, but a later change misses them, and nobody can tell a choice from a copy.
- **A nullable time limit and a yes/no for bonus** allow a bonus without a limit.
- **Waiting only for connected players without a limit** closes the question for someone whose phone went to sleep while they were thinking. Keeping the screen on needs [HTTPS](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API), which a game on a local network lacks.

## Consequences

- A player who has left keeps every question without a limit open until the host goes on or removes them.
- If the host disappears, such a question can stay open until the game is removed, and then gives no points.
- Many players get equal points without the bonus.
- Points by step (clues) need a further rule, designed with them. `step` stays in the function for speed.
