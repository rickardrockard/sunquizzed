# 0011: When a login ends, and what proves a request

Partly superseded by 0012, 0021, 0024.

## Context

After login (ADR 0009) there are two sessions: the app's and Keycloak's. If the app's ends first, the next person at the computer who presses "Log in" becomes the previous user without a password.

## Decision

- **The app's session** is in the backend's memory and ends 12 hours after the latest login, however active it is. Keycloak's lasts 14 days idle, 30 at most. Until then, logging in again asks nothing. Cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` over HTTPS.
- **A second cookie**, `sunquizzed-login`, holds the id of Keycloak's session for 30 days. It proves nothing. Every return from Keycloak, also a failed one, replaces it; deleting the account removes it. With it but no session, `GET /api/account` says `lapsed`, and the page offers both "Log in" and "Log out".
- **Logging out** works with or without the app's session, and ends Keycloak's too. If Keycloak does not answer, nobody is logged out and the answer is `login_unavailable`.
- **Cross-site proof** is the header `X-XSRF-TOKEN`, never a parameter. Every change made with a session needs it, and always logout. A request with a `Game-Token` needs none: no browser sends that by itself.
- **Resetting a password** is one command on the server. It sets a temporary password, which the user must replace, and ends the user's Keycloak sessions.
- **A reset or blocked user keeps open app sessions for at most 12 hours.** Restarting the backend ends them at once, and all running games.

## Alternatives

- **`csrf.spa()`** also accepts the parameter `_csrf`. Another port on the same host could read the cookie and log the user out with it.
- **Always asking for the password** needs no second cookie, but asks after every restart.
- **Keycloak's own logout page** needs an extra press when the app's session is gone.
- **Logging out with the refresh token** was refused: the issuer differs inside the network.
- **Asking Keycloak at each request, or its back-channel logout,** ends sessions sooner, but adds a dependency or an endpoint.

## Consequences

- Cookies ignore ports: every other app on the same host receives the session cookie. Trust them.
- On a shared computer, users must log out.
- M8 needs a shared session store, such as [Spring Session](https://docs.spring.io/spring-session/reference/), that can find an account's sessions.
