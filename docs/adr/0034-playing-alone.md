# 0034: Practice keeps nothing on the server; a shared quiz keeps each run in the database

Status: proposed (2026-12-31)

## Context

The user wants to practise a quiz alone, and later to share one by a link with a scoreboard. A live game lives in memory, with a WebSocket, PIN, host and clock of its own.

## Decision

**Practice** is questions and answers over HTTP, without any state on the server, and no clock. The server judges, and tells what is right after each question, or of single parts that are asked for; the page keeps their first answers. Only the best result per account and quiz is stored.

**What was wrong,** also within a question, is practised by filling in the parts that were right. The server knows nothing of rounds.

**Shared quizzes** have a row per run. Clues, clock and points must be equal for all, so they cannot be the browser's word. A run is times and points; each request works out where it is now.

Both use the same service that judges and shows a question (`Asks`), in a module of their own that knows nothing of `game`.

Contract: [playing alone](../contracts/alone.md).

## Alternatives

- **A live game with one player,** as when trying a quiz: least new code at first. But each takes memory and a connection for as long as someone thinks, strangers with a link could fill both, and pausing for a day would need rules of its own.
- **A row per practice too:** goes on in another device, but needs limits and clearing.
- **Judging in the browser:** all right answers are sent at the start, and the rules are written twice.
- **Leaving out the right parts** of a question, not filling them in: every kind of ask would need its own way to do it, and a scale or a map loses what one places things among.

## Consequences

- A stranger cannot fill the server by practising: it needs login, and leaves at most a row per quiz.
- Someone who changes the page can store any best result, for themselves only.
- Practice begins anew on another device, and what was practised cannot be found later.
- Practice for guests can be opened later without new state.
- A guest can see the answers of a shared quiz and play again in another browser. Accounts cannot.
