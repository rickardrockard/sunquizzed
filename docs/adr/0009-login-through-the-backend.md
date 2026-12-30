# 0009: The backend logs in through Keycloak

Status: accepted when merged (2026-12-28)

## Context

The app is opened as `http://<local address>:8090`, on several addresses at once, and later behind HTTPS. Accounts are kept by Keycloak.

## Decision

- **Login:** the backend is the OpenID Connect client (Spring Security, code flow with PKCE). The browser holds only cookies (ADR 0011).
- **Address:** nginx serves Keycloak 26.8.4 under `/auth`, only the login pages and their files. Keycloak takes its address from the request ([`hostname-strict=false`](https://www.keycloak.org/server/hostname)), and the client's redirect URI is relative, so each address works and no other is accepted.
- **Host names:** nginx answers 421 unless the host is an IP address, a name without a dot, under `.local`, `.lan`, `.internal` or `.home.arpa`, or that of `PUBLIC_URL`. No page on the internet can have the others, which stops DNS rebinding.
- **Issuer:** it follows the address, so the backend does not check it. It fetches tokens and the realm's keys from Keycloak directly.
- **Ending logins and deleting users** goes through Keycloak's admin API, with a service account that may only manage users.
- **Storage:** a database and role of its own in our PostgreSQL, created by a step that runs at every start.
- **Without Keycloak** the app still starts and guests can play.

## Alternatives

- **`keycloak-js`** 26.2.5 fails on `http://10.0.0.80`: "Web Crypto API is not available". It would also keep tokens in the page.
- **HTTPS with our own certificate** makes every phone show a warning.
- **Passwords in our own database** is simplest, but the user chose a JWT issuer.

## Consequences

- **Over plain HTTP, passwords cross the local network unencrypted.** Online use needs HTTPS.
- Another domain needs `PUBLIC_URL`, and an HTTPS proxy needs `TRUSTED_PROXY`.
- [An existing realm is not imported again](https://www.keycloak.org/server/importExport): changing one needs a migration step.
- Minor Keycloak versions break things: [26.8 requires the scope `kc-admin-api`](https://www.keycloak.org/docs/26.8.4/upgrading/).
- About 580 MB more memory.
- `KC_CACHE=local` allows one Keycloak; M8 must change it.
