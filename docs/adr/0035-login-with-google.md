# 0035: Login with Google through Keycloak

Status: accepted when merged. Extends ADR 0009 and 0025.

## Context

The user wants "Log in with Google" beside the password, off unless set up. An invite is still needed, and nobody may take over an account. Details: [google.md](../contracts/google.md).

## Decision

- **Keycloak is the client of Google,** with its [built-in provider](https://www.keycloak.org/docs/26.8.4/server_admin/index.html#_google), alias `google`. The app still knows only Keycloak.
- **Google is asked for `openid` only:** we get its number for the user, no name or address. So an account is never matched by email, which both [Google](https://developers.google.com/identity/openid-connect/openid-connect) and Keycloak warn against.
- **The user chooses a user name** at the first login, in an empty field.
- **The gate of registration also covers `login-actions/first-broker-login`.** Without an invite nothing is made, not even a Keycloak user. The backend refuses as well.
- **An existing account is linked only by its password:** under "Mitt konto" by Keycloak's [`kc_action=idp_link:google`](https://www.keycloak.org/docs/26.8.4/server_development/index.html), always with `prompt=login`; or, with an invite, when the chosen name is taken.
- **A new password from the administrator removes the link.** Otherwise a stranger's Google account would remain on it.
- **Two environment variables.** Unset, the provider is disabled, not deleted, which would lose the links.

## Tried

Keycloak 26.8.4, our nginx and app, and a second realm as Google, Chromium: first login, later login, name taken, linking, a Google account linked elsewhere, closed registration (no user made), login while closed for one linked, deletion and a new login. The app's service account may read and remove links with `manage-users`. Not tried: Google itself.

## Alternatives

- **Spring logs in with Google directly,** beside Keycloak: two kinds of users, and deletion, reset and invites twice.
- **Linking by email** opens an account to whoever controls the address, and stores addresses.
- **Letting Keycloak make the user, and the backend refuse:** simplest, but strangers fill Keycloak, and a host who forgets the link ends up with a second user tied to that Google account.

## Consequences

- Works only at an `https` address with a domain name: [Google's rule](https://developers.google.com/identity/protocols/oauth2/web-server#uri-validation).
- Whoever has only Google and loses it needs the administrator.
- An own address for Keycloak (ADR 0026) would pass the gate; the backend still refuses.
