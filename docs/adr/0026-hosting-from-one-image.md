# 0026: One image, with a PostgreSQL and Keycloak of one's own

Status: accepted when merged (2026-12-30). Supersedes, in ADR 0009, that both are ours.

## Context

Hosted without Compose; an own PostgreSQL and Keycloak are the default (user).

## Decision

- **One image** holds nginx and the backend. The backend listens only inside, as it believes what nginx says of a client. If either ends, the container ends.
- **Only `COPY` in its last stage,** so arm64 needs no emulation. It goes on `ghcr.io` when the user says so, as `1.2.3`, `1.2` and `latest`.
- **The app itself refuses** an `https` `PUBLIC_URL` with a missing or development `DB_PASSWORD` or `KEYCLOAK_CLIENT_SECRET`.
- **PostgreSQL:** two roles and databases, by four statements.
- **Keycloak** is an unchanged 26.8. `keycloak-files`, a command of our image, writes the realm with the client's secret, and a jar with our theme and extension. The realm is imported [only once](https://www.keycloak.org/server/importExport).
- **Later changes to the realm** are commands in the release notes. The app checks the secret, its rights and the lock at start, and logs faults.
- **The browser reaches Keycloak through the app,** under `/auth`, so the gate of ADR 0023 holds.
- **Later, an address of its own** (`KEYCLOAK_PUBLIC_URL`). Strangers can then make Keycloak users, but no accounts (ADR 0025).
- **Compose** keeps its images and check.

## Tried

A prototype, stock Keycloak 26.8.4 and PostgreSQL 18:

- Invites, login, the administrator's work and live games over HTTPS.
- The app starts on PostgreSQL 14-17, which [Keycloak supports](https://www.keycloak.org/server/db). Keycloak 26.7 fails: no `kc-admin-api`.
- An own address, and a stand-in for Google: no account without an invite.
- Moving from Compose by realm export and database dump; the old password worked.

## Alternatives

- **Our Keycloak image** ran with five settings, no files. Less work, but it needs the administrator's password at every start, and our release for each security fix.
- **The app sets up Keycloak** with an administrator's password: that opens every other app's users.
- **The secret as a placeholder** in the realm file: left unset, Keycloak accepted an empty secret.
- **Two images** need settings twice, and a network of their own.

## Consequences

- Without the jar, Keycloak's own look shows "Register" also when closed; nginx refuses the form.
- Keycloak's own port passes the gate: keep it off the internet.
- Test the jar with each Keycloak version.
