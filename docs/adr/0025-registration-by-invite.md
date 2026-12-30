# 0025: Registration by invite

Status: accepted when merged (2026-12-30). Supersedes ADR 0023, except its gate and stored mode.

## Context

People ask for an invite instead of registering and waiting (user). One works in every mode, once, for 14 days.

## Decision

**An account is made only at a login while registration is `open`, or with an invite.**

- **One table** holds requests and invites; approval gives a request a link. 100 rows that began as requests stop new ones.
- **The link** is `/invite#<token>`, 32 random bytes. Browsers never send what follows `#`, so the page posts it and no log has it. The database holds its SHA-256. A lost link is replaced.
- **To Keycloak and back:** a valid token becomes an `HttpOnly` cookie. The gate passes it on to `GET /api/registration`, which lets its holder through. "Register" opens the form with [`prompt=create`](https://www.keycloak.org/docs/26.8.4/server_admin/index.html).
- **Used** when a login creates the account: its row goes in the same transaction, and logins run one at a time. So one link gives one account.
- **Stopped halfway:** the invite remains; open the link again and log in.
- **Without an invite** a Keycloak user returns to `/?login=uninvited`. The administrator can delete them.
- **The email address** is a column in `account`.
- **Users' invites** are rows that name their account. `account.invites` counts what the user has, free or linked; left is that less the links that work, so cancelled and run-out ones return by themselves. A use, or the administrator's removal, takes 1. Who changes or counts locks the account before its invites, as deleting it does.
- **Requests** get the same answer for known addresses. A client address (ADR 0020) may send 10 in 24 hours, counted in memory.

## Tried

A prototype: one link used twice at once gave one account; stopped registrations, two tabs, replaced links and an upgrade worked; registering fails while Keycloak knows another user in the browser.

## Alternatives

- **[Keycloak's invitations](https://www.keycloak.org/docs/26.8.4/server_admin/index.html#inviting-users)** need email and organizations.
- **A Keycloak extension** needs a changed realm everywhere.
- **Our own form** would take passwords (ADR 0009).
- **The address in Keycloak** must be unique.

## Consequences

- Whoever has the link can use it.
- 100 false requests stop others until removed.
- Two people with one link can leave a Keycloak user without an account.
