# 0024: The administrator is a login of its own, not an account

Status: accepted when merged (2026-12-30). Supersedes, in ADR 0018, that only the maker renames or hides a type, and in ADR 0011, that a user who is reset keeps open sessions.

## Context

One administrator, with name and password from environment variables, manages users and data and neither hosts nor plays. The password opens everyone's data.

## Decision

- **The backend checks the login itself,** at `/admin`, against `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
- **None without both,** or with a password under 15 characters ([NIST's minimum](https://pages.nist.gov/800-63-4/sp800-63b.html) for a password alone). The log says why, and the rest runs.
- **Changing the password** applies at the next `docker compose up`. Older sessions end then.
- **Sessions** are in memory, for 30 minutes idle and 12 hours at most. Their cookie is `HttpOnly`, `SameSite=Strict` and has the path `/api/admin`. Every change, login too, needs `X-XSRF-TOKEN`.
- **Lock:** 5 wrong passwords from an address (ADR 0020) stop it for 15 minutes. Not the name, or strangers could lock the administrator out.
- **No rights by mistake:** `/api/admin/**` has its own filter chain and principal type. `Accounts.current()` knows only accounts, so elsewhere the administrator is a guest. A test calls every path.
- **Users** come from Keycloak through the service account, whose `manage-users` was enough when tried.
- **Resetting** gives a random temporary password, shown once, and lifts the lock. Resetting and deleting end the user's sessions in Keycloak and the app at once.
- **The log** names each login, change and quiz read.

## What limits a stolen password

It shows no passwords and does not log in as a user, except by a reset, which that user notices. The log shows it. A new password shuts it out; a backup brings back what was deleted.

## Alternatives

- **A user in Keycloak with a role** has the lock and could have a second factor. But every start must create, rename or remove it; the name may be taken; strangers can lock it; and every check of a login must know the role.
- **Only from the home network** stops a stolen password best, but also approving while away.

## Consequences

- No second factor. It can be added later.
- Many addresses give more guesses: use a random password.
- On plain HTTP the password crosses the network unencrypted.
