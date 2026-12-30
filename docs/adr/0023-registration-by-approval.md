# 0023: A registration waits as a user without an account

Mostly superseded by 0025.

## Context

The user wants to choose who may register, and to approve requests by hand. [Keycloak](https://www.keycloak.org/docs/26.8.4/server_admin/index.html) can only turn registration on or off.

## Decision

**A request is a Keycloak user without a row in `account`.** Nothing else is stored. Approving creates the row, refusing deletes the user, as ADR 0022 does. So earlier accounts need no approval, and the rest of the app never meets one that waits.

**Modes:** `open`, `approval`, `closed`. Only `open` creates the account at the first login. Otherwise a user without one returns, not logged in, to `/?login=waiting`.

**The gate:** before anything under `login-actions/registration`, nginx asks `GET /api/registration` ([`auth_request`](https://nginx.org/en/docs/http/ngx_http_auth_request_module.html)). Refused leads to `/?login=closed`, and the login page hides "Register". If the backend is down, nobody registers.

**Floods:** the limits per address (ADR 0020), and with `approval` the gate closes while 100 wait. It counts at most every 10 s. Many can be refused at once.

**The mode** is stored when the administrator chooses it, separately for `PUBLIC_URL` on https and not. Until then it is `closed` with https, otherwise `open`. So a choice at home never opens the app online.

**What the person sees:** that the request waits, to log in later, and that a name which stops working was refused. Then Keycloak says "wrong username or password", and the name is free.

## Tried

A prototype, on a realm made by `main` and not imported again:

- The old account logged in, with its quiz. A new user waited, and got in once it had a row.
- With 3 allowed to wait, the fourth was refused.
- When closed, forms opened earlier were refused, also with other spellings of the path and through `prompt=create`.

## Alternatives

- **Keycloak's own switch,** `registrationAllowed`, needs `manage-realm`: with `manage-users` the answer was 403. It cannot hold back.
- **Disabled users in Keycloak** need an extension that disables new ones.
- **A state in `account`** must be respected by every query, also the one that gives old quizzes to the first account.

## Consequences

- Without an administrator, `closed` stays closed, and requests wait.
- 100 false requests stop registration until they are refused.
- Listing requests needs Keycloak to be up.
- A user whose first return to the app failed before the upgrade counts as a request.
