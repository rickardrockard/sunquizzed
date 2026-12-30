# 0013: Two tabs that log in at once, and the language of Keycloak's pages

Status: accepted when merged (2026-12-29). Extends what ADR 0012 says about a used return.

## Context

Two tabs that send the password at the same moment share one login in Keycloak. The later one comes back with a used login, is told that its page has expired, or is shown a new form that says logging in took too long, while the browser is being logged in by the other.

A user who registered in one language got the pages that know the name in that language, whatever the app is in: Keycloak stores it with the user and puts it before what the app asks for.

## Decision

- **The backend remembers for a minute how a login that came back ended.** A failed return that is used or `authentication_expired` leads to `/` if the request carries the state cookie of a login that succeeded. While that one is being worked on, the request waits for it, at most 10 s; for one that has not arrived, 3 s. At most 50 requests wait at once. It gets no session and no cookie that asks for the password.
- **The theme asks the app** before it shows "took too long", and goes to it if somebody is logged in.
- **Keycloak gets one extension**, `keycloak/providers`: the language of the app comes before the stored one. A choice on Keycloak's own page still comes first.

## Alternatives

- **Sharing the first tab's session** with the second would hand out a session for a state cookie.
- **Removing the stored language** means overriding more templates, and changing users at every start.

## Consequences

- A real failure is shown: one without another login that worked, though up to 3 s later while another login of the browser is under way, and 3 s later on Keycloak's page.
- The extension uses an internal interface of Keycloak, which its build warns about: check it at every upgrade. `login.spec.ts` fails if the language no longer follows.
- With several backends, what is remembered would have to be shared, like the logins under way.
