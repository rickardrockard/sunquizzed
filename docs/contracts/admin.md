# Registration and administration

ADR 0023-0025, 0031. Errors: [architecture](../architecture.md#errors).

## Registration

```
GET    /api/registration      204, or 403 invite_needed or registration_closed
POST   /api/invite-requests   {"email":"anna@example.com"}  204, 403 registration_closed, 429 too_many_attempts
POST   /api/invite            {"token":"..."}  200 {"email":"anna@example.com"}, 404 invite_not_found
GET    /api/login/keycloak?register=true&returnTo=/&language=sv   opened as a page
```

All are for anyone. With a session, a `POST` needs `X-XSRF-TOKEN`, as elsewhere.

- **`GET /api/registration`:** 204 if this browser may register now: registration is `open`, or its cookie holds a valid invite. `invite_needed`: only with an invite, which can be requested. `registration_closed`: nor can one be requested. nginx and Keycloak's login page ask it.
- **Requesting** works in the mode `approval`, while fewer than 100 rows began as requests, approved ones included. 204 says only that the request was received: it is the same for an address that already has a request, an invite or an account. An address, whatever its case, has one row; asking again sets a new `requestedAt`. A client address may send 10 in 24 hours.
- **`email`** has at most 254 characters after trimming, and the form that [browsers require](https://html.spec.whatwg.org/multipage/input.html#valid-e-mail-address) with a dot in the domain; otherwise `required`, `too_long` or `invalid`.
- **The link** is `<address of the app>/invite#<token>`. `POST /api/invite` sets the cookie `sunquizzed-invite` (`HttpOnly`, `Lax`, path `/`, 4 hours) and does not use up the invite. `email` is missing if the invite has none. `invite_not_found`: used, cancelled, replaced, run out or never valid.
- **`register=true`** opens the registration form instead of the login.

A login that creates an account uses up the invite in the cookie, also when registration is `open`. An existing account never does. Every successful login removes the cookie.

A login or registration can end at `/?login=uninvited` (a user without an account, and no valid invite) or `/?login=closed` (no registering without an invite). After `uninvited`, `GET /api/account` says `lapsed`.

## Invites from users

The administrator gives a user a number of invites. The user makes the links. Needs login.

```
GET    /api/invites        200 {"left":3,"publicUrl":"https://quiz.example.com","invites":[{"id":"6d29...","expiresAt":"2027-01-13T06:02:09Z"}]}
POST   /api/invites        201 {"id":"...","token":"...","expiresAt":"..."}, 409 no_invites_left
DELETE /api/invites/{id}   204, or 404 invite_not_found
```

- `invites` are the user's own that still work, soonest to run out first. `publicUrl` and `token` are as for the administrator.
- Making one takes 1 from `left`. One that its user cancels, or that runs out unused, gives it back; one that the administrator cancels does not.
- Deleting the user's account cancels their unused invites.

## Administrator

The log names who made each change and quiz read: "The administrator" (the environment's), or the user's name and id.

Every path here needs an administrator, except login: the session of the one from the environment, or the app's session of a user whose account has the mark, read at each request. Otherwise: 401 `admin_login_required`. If no administrator is set up in the environment, all are 404 `not_found`, and marks do nothing. Changes, login too, need `X-XSRF-TOKEN`, whose cookie any answer sets, so `GET` something first.

```
POST   /api/admin/login      {"username":"...","password":"..."}  204, 403 wrong_password, 429 too_many_attempts
POST   /api/admin/logout     204, also without a session
GET    /api/admin/overview   200 {"registration":"approval","online":true,"publicUrl":"https://quiz.example.com","requests":3,"used":312000,"max":107374182400}
                                    with "ownLogin":true if in by a user's own login
PUT    /api/admin/registration  {"mode":"closed"}  204

GET    /api/admin/invites    200 {"invites":[...]}
POST   /api/admin/invites    {"email":"..."} or {}  201 {"id":"...","token":"...","expiresAt":"..."}, 409 invite_exists
POST   /api/admin/invites/{id}/link     200 as above, or 404 invite_not_found
POST   /api/admin/invites/remove        {"ids":["..."]}  204

GET    /api/admin/users      200 {"users":[...]}
GET    /api/admin/users/{id}
POST   /api/admin/users/{id}/password   200 {"password":"..."}
POST   /api/admin/users/{id}/unlock     204
PUT    /api/admin/users/{id}/invites    {"left":5}  204
PUT    /api/admin/users/{id}/administrator  {"administrator":true}  204
DELETE /api/admin/users/{id}            204

GET    /api/admin/quizzes/{id}          200 as GET /api/quizzes/{id}
DELETE /api/admin/quizzes/{id}          204
DELETE /api/admin/media/{file}          204, or 409 media_in_use
GET    /api/admin/question-types        200 {"questionTypes":[...]}
PATCH  /api/admin/question-types/{id}   name, hidden or both; 200 with the type
DELETE /api/admin/question-types/{id}   204, also if gone
```

**Invites.** Those without a link first, oldest first; then by `expiresAt`:

`{"id":"6d29...","email":"anna@example.com","requestedAt":"2026-12-30T06:02:09Z","expiresAt":"2027-01-13T06:02:09Z"}`

- `requestedAt` is missing if the administrator made it, `expiresAt` until it has a link, `email` if it has none. `requests` in the overview counts those without a link.
- `/link` approves a request. If there is a link already, it makes a new one, for 14 days from now, and the old one stops working.
- `token` is not shown again. The frontend makes the link of it and `publicUrl` in the overview, which is missing if `PUBLIC_URL` is not set; then the address that the page is open on.
- `invite_exists`: the address has a row already; use that one.
- `remove` takes 1-100 ids: it refuses requests and cancels invites, and passes over unknown ids.
- `from` is the `id` of the user who made it, and is missing for the others. `/link` does not work for these: 404.
- An invite that has run out is not listed or counted, and is deleted within an hour.
- The log names the `id`, never the address or the token.

**Users.** `id` is Keycloak's. In the list, those without an account first, then by name:

`{"id":"b657...","username":"anna","registeredAt":"2026-12-30T05:17:04Z","account":true,"email":"anna@example.com","quizzes":3,"files":4,"bytes":312000}`

- `account` is false for a user of Keycloak who registered but has not logged in with a valid invite. Opening one and logging in gives the account; the administrator can delete the user.
- `email` is missing if there is none.
- `username` and `registeredAt` are missing if Keycloak no longer has the user; only deleting works then.
- One user also has `locked`, and as lists `quizzes` (`id`, `title`, `questions`, `updatedAt`) and `files` (as in `/api/media`).
- `mode` is `open`, `approval` or `closed`.
- `invitesLeft` is how many more invites the user can make, 0 without an account, in the list too. `PUT .../invites` sets it, 0-100. A user without an account cannot have any: 404 `user_not_found`.
- `administrator`, in the list too: the account has the mark. `PUT .../administrator` sets or takes it, also one's own; without an account 404 `user_not_found`. A reset password and a deleted account take it. The one from the environment is no user and has none.
- An unknown user is 404 `user_not_found`.
- `password` is temporary: the user must replace it at the next login. It is not shown again.
- What deleting a user removes: ADR 0010, 0017.
- While Keycloak does not answer, what needs it is 503 `login_unavailable`. Invites and the overview do not.

**Quizzes and files** go as when their owner deletes them. A running game goes on.

**Question types** are as in [authoring](authoring.md#question-types), without `own` but with `builtIn`, and `maker`, the user's `id`, if there is one. A built-in type can be hidden, not renamed, as the app translates its name: `name` is then `invalid`. Nor deleted: 404 `question_type_not_found`.
