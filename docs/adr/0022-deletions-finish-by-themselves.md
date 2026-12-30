# 0022: An account deletion finishes by itself

Status: accepted when merged (2026-12-29). Supersedes, in ADR 0010, that the deletion commits once Keycloak has deleted the user.

## Context

Keycloak was called inside the deletion's transaction. A failed commit left a user gone from Keycloak with the account and its quizzes in place, and only a script could finish that.

## Decision

- One transaction deletes the account and what ADR 0010 says, and saves the user's Keycloak id in `keycloak_deletion`. There is one server, so no queue or lock is needed.
- After the commit Keycloak deletes the user; then the row is removed. A user already gone counts as deleted.
- What is left is tried again at start and every 30 seconds.
- A login of a user with a row, or deleted since the start, is refused.
- The request answers 204 once the transaction has committed, also if Keycloak fails.

## Alternatives

- **Marking the account and deleting it later** keeps quizzes and results in a half-deleted state that every read would have to respect.
- **Answering 503 while Keycloak is down** would report a failure of what cannot be undone.

## Consequences

- A deletion no longer needs Keycloak to be up, and holds no database connection while waiting for it.
- Until Keycloak has done its part, the user name stays taken, and its password still opens Keycloak but not the app.
- A Keycloak that always refuses, as with a wrong client secret, leaves the users there; the log warns at every try.
