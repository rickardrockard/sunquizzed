# Login with Google

ADR 0035. Built in M15. The guide: [Log in with Google](../going-online.md#log-in-with-google).

## For whoever hosts

Two variables, for the app: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Both or neither; only with an `https` `PUBLIC_URL`, otherwise the app stops with an error that says so.

1. In [Google's console](https://console.cloud.google.com/): a project; the consent screen with the user type External; an OAuth client of the type Web application, with the redirect URI `<PUBLIC_URL>/auth/realms/<KEYCLOAK_REALM>/broker/google/endpoint`. `keycloak-update` prints it.
2. Publish the app there. With `openid` alone Google [requires no verification](https://support.google.com/cloud/answer/13463073); showing a logo and name needs a lighter one, with the address of a privacy text: `<PUBLIC_URL>/manual#privacy`.
3. Set the variables and run `keycloak-update`, the line that upgrades use already. It also turns Google off again when they are gone.

With Compose, `start-keycloak` does step 3 at each start. **A Keycloak shared with other apps:** all of this is in the app's own realm. One OAuth client in Google can serve several realms, with a redirect URI for each.

## In Keycloak

What `keycloak-update` and `start-keycloak` make, each time, so that running them again changes nothing. The secret goes through standard input, never on a command line.

- The provider `google`: `defaultScope` `openid`, `prompt` `select_account` (after logging out, Google otherwise lets the next person at the computer in), `storeToken` and `trustEmail` false, `syncMode` `IMPORT`, `disableUserInfo` true. If the variables are gone: `enabled` false.
- A mapper `oidc-username-idp-mapper` with the template `${CLAIM.none}`: the field for the name is then empty. Without it Google's number stands there.
- In the flow `first broker login`, "Review Profile": `update.profile.on.first.login` `on`.
- The required action `idp_link`: `max_auth_age` 0, so that linking always asks for the password.
- The client `sunquizzed` gets the scope mapping `account` / `manage-account-links`, which linking needs.

The last one also goes in `realm.json`: harmless without Google.

## nginx

- Let through, only when Google is on: `^/auth/realms/<realm>/broker/(google/(login|endpoint)|after-first-broker-login)\z`. All else under `broker/`, such as `google/token`, stays 404.
- `login-actions/first-broker-login` gets what `login-actions/registration` has: the gate, the limits, and `/?login=closed`. Always.

## The app

- `GET /api/registration` and `GET /api/account` say `"google":true` when it is on: a guest and a registration that may be made are then 200 with that, not 204. The app has `GOOGLE_CLIENT_ID` for this, not the secret.
- `GET /api/login/keycloak?with=google` adds [`kc_idp_hint=google`](https://www.keycloak.org/docs/26.8.4/server_admin/index.html#_client_suggested_idp). The invite's page, which goes straight to the form for a password, has a second button for it.
- `GET /api/login/keycloak?connect=google` adds `kc_action=idp_link:google` and `prompt=login`. Only with a login, and only as a press on a page of the app (`Sec-Fetch-Site: same-origin`, or none sent): a link from elsewhere is an ordinary login. Otherwise as without it. On return `kc_action_status` is `success`, `cancelled` or `error`; the page goes to `/account?google=<status>`.
- `GET /api/account/google`, not there while off: `{"linked":true}`, or 503 `login_unavailable`. "Mitt konto" shows "Logga in med Google: på", or the button "Koppla Google".
- `POST /api/admin/users/{id}/password` also removes the link: `DELETE .../users/{id}/federated-identity/google`, where 404 is fine, also while off, as a link outlives that. The question before it says so while on. Whoever had only Google then logs in with the new password, and can link again.
- **After a reset** the app remembers it (`password_reset`) until the user has linked Google anew by "Koppla Google", which they themselves pressed after the reset (the return must be their own). Keycloak can still write a link meanwhile by another way; the app removes it where it comes upon it, at a login (refused, every session ended, `/?login=relink`) and on `GET /api/account/google`. A login with the password that finds such a link is refused once too, as the app cannot tell the two apart. While off, the link is only removed.
- **Deleting** the account deletes the Keycloak user with the link. A later login with Google begins anew, and needs an invite. Google still lists the app among the user's connections; the page says where to remove it.
- **`/?login=closed`** also says: whoever has an account logs in with the password and links Google under "Mitt konto".

## Keycloak's pages

The theme dresses the button, with Google's sign as [its rules](https://developers.google.com/identity/branding-guidelines) say (as it is now the sign fills the card), and has own words in both languages for: choosing a name ("Välj ett användarnamn", "Det syns för andra som spelar."), a taken name ("Namnet är upptaget. Är kontot ditt? Logga in med lösenordet, så kopplas Google till det."), linking, and "Det Google-kontot är redan kopplat till ett annat konto". The footer hides the button where the page is not on `https`, as Google would refuse there.

## The privacy text gains

> Den som loggar in med Google: Google får veta att personen loggar in här och när. Appen får bara ett nummer som Google har för personen, inte namn eller e-postadress. Numret tas bort med kontot.

> Whoever logs in with Google: Google learns that the person logs in here, and when. The app gets only a number that Google has for the person, no name or email address. The number is deleted with the account.

## Tests, without Google

A second realm in the same Keycloak plays Google, with a user who has an email address and a name in it. The test replaces the provider `google` by one of the kind `oidc` with the same alias and settings, after checking those that `keycloak-update` made. The browser of the tests reaches that realm at Keycloak's own port. In `e2e/hosting-test.sh`, as it has HTTPS and an unchanged Keycloak.

Cannot be tested so: Google's own addresses and its console. Whoever releases it tries once with a real client.
