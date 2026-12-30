# 0031: A user can be an administrator, by a mark on the account

Status: accepted when merged (2026-12-30). Changes ADR 0024, which keeps the administrator apart from all accounts.

## Context

The user wants to do the administrator's work with the own login, without logging out. The data is not sensitive, so it is kept simple.

## Decision

- **A column on `account`,** not a role in Keycloak, which other apps share.
- **An administrator** can make any account one, or take it away, and does all that the one from the environment does.
- **`/api/admin/**` accepts** the environment administrator's session, or the app's session of a marked account that is not over. The mark is read at each request, so taking it away stops open sessions at once. No second password.
- **A reset password or a deleted account** takes the mark.
- **The environment's administrator** is as before, and no user. Without one set up, `/api/admin/**` is not there and marks do nothing.
- **Elsewhere** a marked user is an ordinary host.

## Consequences

- A stolen login of a marked user opens everyone's data, for as long as the app's session and the Keycloak password last. ADR 0024's short, strict session does not cover these.
- The app's session cookie is `SameSite=Lax`; changes still need `X-XSRF-TOKEN`.
