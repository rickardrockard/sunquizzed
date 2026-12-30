# 0007: Scoring blocks judge, and speed is a separate rule

Status: accepted (2026-12-27). ADR 0014 replaces `speed`

## Context

M3 has exact choice with a time bonus. Free text judged by the host, clues and maps (`docs/backlog.md`) should fit later.

## Decision

`ScoringBlock` keeps `read` and gains:

```java
/** One verdict per answer, in the same order. No side effects; may be called again. */
List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers);

record Answer(JsonNode value, Duration elapsed, int step, Double hostShare) {}
record Verdict(Double share) {}   // 0 to 1; null: waiting for the host
```

`input` and `scoring` are the type's settings merged with the question's values. `elapsed` is from opening to arrival, `step` the last part shown (0 in M3), `hostShare` the host's ruling or null.

`InputBlock` gains a check of a sent answer, in the pattern of `read`: faults at `/answer/...`, and a value with the options in the question's order, so equal answers compare equal.

Speed is a function that knows neither block nor game: `factor(elapsed, timeLimit, step)`, from 0 to 1. The time bonus is `0.5 + 0.5 × timeLeft / timeLimit`, with `timeLeft` never below 0. Points are `Math.round(max × share × factor)`. A missing answer is not judged and gives 0.

Later speed rules are chosen by an optional `speed` in the type's `blocks`, beside `scoring`. Missing means the time bonus, so stored rows and `format` stay.

How `judge` covers each case:

- **Exact choice:** 1 if the sets are equal, else 0. Time bonus.
- **Free text:** `hostShare`, or 1 at once for a listed answer. Time bonus.
- **Clues:** any block. A speed rule by `step`: 1, 0.8, 0.6, 0.4, 0.2.
- **Map, distance:** falls from 1 to 0. **Area:** 1 inside, else 0. Speed as chosen.
- **Map, closest wins:** ranks the whole list. No speed.

## Alternatives

- **A method per answer that returns true or false** is simplest and enough for M3, but fails for the later cases.
- **Blocks that return points** would each repeat the time bonus.
- **A separate interface for host-judged blocks** makes the game treat them as a special case.

## Consequences

- The game stores rulings and calls `judge` again; while a verdict waits, it stays in `QUESTION_CLOSED`.
- Clues also need the game to open a question in steps, and a varying number of clues needs a new content block.
