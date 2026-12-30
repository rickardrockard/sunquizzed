# 0012: When a login asks for the password again

Status: accepted when merged (2026-12-28). Supersedes, in ADR 0011, what a return from Keycloak does to `sunquizzed-login`, and that logging in again always asks nothing.

## Context

Keycloak can know a user whom the app has not logged in: the return came too late, failed or never arrived. The next person at the computer who presses "Log in" would become that user without a password.

## Decision

- **A third cookie**, `sunquizzed-ask`, makes the next login send `prompt=login`, so Keycloak asks for the password. It is set by a logout, and by a failed return that carries a `code`. A successful login removes it. It proves nothing and lasts 400 days.
- **A failed return replaces `sunquizzed-login`** only if it carries a `code` and this browser started that login. The proof is one cookie for each login under way, kept 30 days, at most ten in a browser.
- **A login is waited for 4 hours.** The backend keeps those under way in memory.
- **A used return** leads to `/` if the browser is already logged in by it: Keycloak sends this to tabs opened at the same moment.

## Alternatives

- **Always asking for the password** needs no cookie, but asks after every restart of the backend.
- **Trusting a longer wait** only moves the limit: Keycloak's page can be left open for any time.
- **Replacing `sunquizzed-login` at every return** lets any site log a browser out, or choose what "Log out" ends.

## Consequences

- Keycloak's page then names the last user. Another person presses "Log in with another name" below the name.
- A forged return makes a browser type a password, nothing more.
- A login whose return never arrives sets no cookie. If nobody has logged out since the last successful login, the next "Log in" is then silent. Accepted: "Log out" closes it.
