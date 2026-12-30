# 0021: Running games are saved between questions

Status: accepted when merged (2026-12-29). Replaces what 0003, 0010 and 0011 say about restarts

## Context

The user wants games to survive a restart. Nothing under a game's lock may wait for the database.

## Decision

**One row per game** in `saved_game`, owned by `game`: `id`, `created_at`, `format`, `quiz` (`jsonb`, written once) and `progress` (`jsonb`: everything else).

**Always at rest.** While a question is read or open, the step before it is saved: the lobby, or the last leaderboard with its rulings. After a restart no clock runs, and the host asks that question again.

**When.** Every change except an answer marks the game. Every 0.5 s one thread copies marked games under the lock, then writes without it, until it works. An orderly stop also saves.

**Lost at worst:** the open question, and what happened in the last 0.5 s or while the database was away. A lost join is made again.

**Loading** comes before the web server starts: browsers forget a refused token. `revision` continues from the clock's milliseconds, as clients ignore lower ones. The host's 30 minutes restart.

**Tokens and `joinId`s** are saved as SHA-256 hashes. After a restart, whoever asks for a token gets another; both work.

**Login** ends, but the host's browser goes on by token. Another browser logs in and uses `GET /api/games`.

**Removal.** A removed game's row goes once its results are in the history. A finished game that is loaded is handed over again; its id prevents a second copy. An unreadable row is logged, skipped, and deleted at a start 24 hours after creation.

**The player's page** must forget what it sent when `questionNumber` falls, or when a state after a lost connection has no `answer`.

## Tried

A prototype: 200 players, 30 questions, 2.7 MB of JSON. Lock at most 1.6 ms, writing 70 ms, loading 160 ms. In a browser, a killed game was back in 5.6 s.

## Alternatives

- **Saving only at an orderly stop** is simplest; a crash loses all.
- **Saving open answers and the clock** needs a pause and a new screen.
- **Tables per player and answer** cost code; nobody queries them.
- **Redis** is one more service.

## Consequences

- Never two backends on one database before M8, where a row can name its replica.
- New fields need defaults, or a new `format`.
