# Architecture

Read only your task's contracts:

| Contract | Contents |
|---|---|
| [`authoring.md`](contracts/authoring.md) | Quizzes, questions, question types, uploaded files |
| [`accounts.md`](contracts/accounts.md) | Login, sessions, history |
| [`admin.md`](contracts/admin.md) | Registration, administrator |
| [`studio.md`](contracts/studio.md) | Questions with a design, ready-made quizzes |
| [`pages.md`](contracts/pages.md) | Info pages between questions |
| [`links.md`](contracts/links.md) | Sound and video by MeTube |
| [`alone.md`](contracts/alone.md) | Playing alone |
| [`help.md`](contracts/help.md) | Help, manual |
| [`google.md`](contracts/google.md) | Google login |
| [`live-game.md`](contracts/live-game.md) | Commands, live state, answers, joining |

## Overview

A browser (Angular) reaches the backend (Spring Boot, `/api`) and Keycloak (`/auth`, login pages) through nginx; both use PostgreSQL. nginx serves the uploaded files, and the flags (ADR 0037). Containers run as non-root with any user id.

**Gone when the backend restarts:** answers to an open question; connections; sessions; logins under way. Games are saved between questions (ADR 0021).

## Running it

`compose.yaml`, or one image (`hosting/`, ADR 0026) of nginx and the backend, which listens inside only; either ending ends both. PostgreSQL and Keycloak are then one's own: `keycloak-files` writes the realm from `keycloak/realm.json`, and a jar.

## Backend

Feature modules (`backend/README.md`) use each other's public services only.

A Keycloak user may lack an account (ADR 0025). The administrator is none (ADR 0024, 0031).

`account` publishes `AccountLoggedIn` and `AccountDeleted` as events in its transaction; writes for an account first call `Accounts.hold`.

**Live games** are kept by `GameStore` and sent by `GamePublisher` (ADR 0003). It hands out the live `Game` itself, which `GameService` changes under the game's lock. A thread saves copies to `saved_game`. Nothing under the lock waits for the database or a client.

Never edit a merged migration.

## Question types

A question is a `design`: rows of areas of blocks, and asks of what the player does with them (ADR 0027, 0030; `docs/contracts/studio.md`). A type is a design without what is right, to start from; types never change. Hosts make types (ADR 0018), shared with everyone, and some are built in.

- **Translation:** the frontend looks up `questionType.<id>.name` and `questionType.<id>.texts.<block id>`, or shows the stored text.
- **Unknown block or type:** clients show what they can and say that a part is missing.
- **Points** (ADR 0007, 0014), for a question with one part: `round(max × share × speed)`. `share` is 1 or 0; `speed` is `0.5 + 0.5 × timeLeft / timeLimit` with the timing `speed`, otherwise 1. Several parts: `docs/contracts/studio.md`.

## Frontend

Players' pages are for the phone first (user). A registry picks components by block name. Shared parts and rules: `frontend/README.md`.

## Requests

`GET /api/openapi` gives paths, bodies and codes, except login's, but not a path's errors or what `design`, `answer` and `solution` hold. Unknown fields are dropped.

### Errors

Always `application/problem+json`; without `code`, not from the backend.

```json
{"status":400,"code":"validation_failed","errors":[
 {"pointer":"/design/rows/0/0/blocks/0/text","code":"too_long","params":{"max":300}}]}
```

- 400 `validation_failed`, `malformed_request` (bad JSON, wrong type)
- 401 `login_required`, `admin_login_required`
- 403 `not_allowed` (wrong role), `player_removed`, `csrf_failed`, `registration_closed`, `invite_needed`, `wrong_password`
- 404 `quiz_not_found`, `question_not_found`, `question_type_not_found`, `result_not_found`, `share_not_found`, `user_not_found`, `invite_not_found`, `not_found` (path), `game_not_found` (unknown PIN, or missing or wrong token)
- 405 `method_not_allowed`
- 409 `quiz_changed`, `media_in_use`, `invite_exists`, `no_invites_left`, `too_many_question_types`, `too_many_quizzes`, `too_many_links`, `too_many_shares`, `quiz_not_shareable`, `share_closed`, `share_full`, `server_full`, and for games `too_many_games` (unfinished ones of the host), `answers_waiting`, `no_players` (starting), `quiz_not_playable` (no questions, or an unknown block), `nickname_taken`, `game_full`, `game_locked`, `game_finished` (joining), `game_moved_on`, `question_closed`, `already_answered`, `not_playing`
- 413 `file_too_large`, `question_too_large`, `quiz_too_large`, `request_too_large`, 415 `unsupported_file`, 507 `storage_full`, `own_storage_full`
- 429 `too_many_attempts` (wrong PINs or administrator passwords, invite requests), `too_many_uploads` (10 at once), `too_many_connections` (live, per token), `too_many_joins`. All limits: ADR 0020
- 500 `internal_error`, 503 `database_unavailable`, `login_unavailable`, `server_busy`

A backend 5xx has an `id`, also logged.

`errors` lists all faults that need no missing or unknown value. `pointer` is a JSON Pointer into the request body. Field codes: `required` (also null or only whitespace), `too_long` `{max}`, `out_of_range` `{min,max}`, `too_few` `{min}` and `too_many` `{max}` (list items; an empty pointer means a full quiz), `duplicate` (at the later one), `unknown` (type, option or file), `invalid` (format or characters), `mismatch` (not every question exactly once, or lists of unequal length).
