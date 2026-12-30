# 0025: Registration by invite

Status: accepted when merged (2026-12-30). Supersedes ADR 0023, except its gate and how the mode is stored.

## Context

People ask for an invite instead of registering and waiting (user). An invite works in every mode, once, for 14 days.

## Decision

**An account is made only at a login while registration is `open`, or with an invite.**

- **One table** holds requests and invites; approving a request gives it a link. 100 rows that began as requests, approved or not, stop new requests.
- **The link** is `/invite#<token>`, 32 random bytes. Browsers never send what follows `#`, [nor in a `Referer`](https://www.rfc-editor.org/rfc/rfc9110.html#name-referer). The page posts it, so no log has it. The database holds its SHA-256. A lost link is replaced.
- **To Keycloak and back:** a valid token becomes an `HttpOnly` cookie. The gate passes it on to `GET /api/registration`, which lets its holder through. "Register" opens the form with [`prompt=create`](https://www.keycloak.org/docs/26.8.4/server_admin/index.html).
- **Used** when a login creates the account: its row goes in the same transaction, and logins run one at a time. So one link gives one account.
- **Stopped halfway:** the invite remains. Who already chose a user name opens the link again and logs in.
- **Without an invite** a Keycloak user returns to `/?login=uninvited`. The administrator can delete them.
- **The email address** is a column in `account`.
- **Requests** get the same answer whether or not the address is known. A client address (ADR 0020) may send 10 in 24 hours, counted in memory.

## Tried

A prototype:

- Two people with one link at once, five times: one account each time.
- A registration stopped before its return, two tabs, and cancelled and replaced links.
- An installation from before M9 kept its account and quiz.
- While Keycloak knows another user in the browser, registering fails until they log out.

## Alternatives

- **[Keycloak's invitations](https://www.keycloak.org/docs/26.8.4/server_admin/index.html#inviting-users)** go by email and belong to organizations.
- **A Keycloak extension** that checks tokens needs a changed realm in every installation.
- **Our own form** would take passwords (ADR 0009).
- **The address in Keycloak** must be unique: a second user got 409.

## Consequences

- Whoever has the link can use it: verify the address before relying on it.
- 100 false requests stop others until removed.
- Two people with one link can leave a Keycloak user without an account.
