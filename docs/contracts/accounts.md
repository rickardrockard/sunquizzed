# Accounts and history

Errors: [architecture](../architecture.md#errors).

## Accounts

ADR 0009-0013. With a session cookie, changes without `Game-Token` need Angular's `X-XSRF-TOKEN` header; logout always does.

```
GET    /api/login/keycloak?returnTo=/quizzes&language=sv   opened as a page
GET    /api/logged-in  Keycloak's way back
GET    /api/account    200 {"username":"anna","nickname":"Åsa","administrator":true}, {"lapsed":true}; guest 204
DELETE /api/account    204
POST   /api/logout     204
GET    /api/games      200 {"games":[{"pin":"482913","role":"host","token":"...","quizTitle":"..."}]}
```

- `lapsed`: the app's session has ended, but Keycloak's may live, so offer both login and logout (ADR 0011).
- `nickname` is omitted until used.
- `/api/games` lists unfinished games, newest first.
- Failed logins end at `/?login=failed`; too many at `/?login=busy`; [others](admin.md#registration).
- Quizzes, media, history, `/api/games` and deleting need login.
- The app's session lasts 12 hours from login.

What deleting an account removes: ADR 0010, and for files 0017. 204 means that the app's part is done and cannot be undone; Keycloak's user is deleted at once or later (ADR 0022).

## History

ADR 0010. Games are saved when they end, if a question has closed and anyone in them has an account.

`GET /api/results/played` and `/api/results/hosted` give `{"games":[...],"next":"01a9..."}`: 20, latest first; `next`, missing on the last page, is the following `?before=`.

- `played/{gameId}` adds `questions`, the closed ones: `design` as in the live state, `solution`, `answer`, `share` and `points`. Both of the last are missing if the player was not in it; an `answer` without them was never ruled on.
- `hosted/{gameId}` adds `players` by place, and [`questions`](history.md).
- `correct` counts shares of 1.
- Files in questions may be gone.
