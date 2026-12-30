# 0010: Accounts in games, and saved results

Status: accepted (2026-12-28), see 0021

## Context

Live games know only tokens (ADR 0008) and are kept in memory.

## Decision

**In a game**, the token is the only proof. A session only obtains tokens: by creating, by joining, and again from `GET /api/games`. So an expired login disturbs no game.

**Joining.** The client says `asAccount` when it shows the user as logged in. Without a session that gives `login_required`, never a silent guest. An account already in the game gets the same token; one that the host removed may join again.

**Tables**

- `account`: `id`, `subject` (Keycloak's `sub`, unique), `nickname`, time created.
- `quiz.owner_id`: the earliest account takes over quizzes without an owner, at each of its logins. Logins take a lock, so one is first.
- `played_quiz`: a copy of the quiz, unique by quiz id and `version`, written when first needed.
- `game`: `id`, played quiz, host account, time finished.
- `game_result`: game, account (null for guests), nickname, place, points, and answer, share and points per closed question that the player was in.

**Saving.** A game gets its id when created, so saving twice has no effect. It is saved on finishing or unfinished removal, never if no question closed. Removed players are not. A failure is logged and retried every 30 seconds until the backend stops.

**Deleting**

| Deleted | Effect |
|---|---|
| Quiz | Results stay, with their copy |
| Account, as host | Quizzes go. Games stay for players with accounts, without a host; guests' nicknames and answers are cleared |
| Account, as player | Place and points stay for the host; account, nickname and answers are cleared |

Games without any account go too, then played quizzes without games. The transaction commits once Keycloak has deleted the user. The account's sessions end; a running game goes on and is saved without it.

**Modules.** `result` owns the last three tables. `account` announces logins and deletions as events.

## Alternatives

- **Referring to the live quiz** loses history when it is edited.
- **The session as proof in games** complicates every command.

## Consequences

- **Whoever registers first gets the old quizzes with their answers,** and deleting that account deletes them.
- A game that is running when the backend stops is lost (ADR 0003), as is a result not yet saved.
