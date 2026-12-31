# 0020: Limits against misuse

Status: accepted when merged (2026-12-29)

## Context

Strangers will reach it. A school's 200 players may share an address.

## Decision

**nginx, by address:**

- **Live connections:** 500, 1000 in total. Reconnecting, 200 players hold 400.
- **Keycloak's pages:** 200 at once, then one a second. A login takes 2-4.
- **Registrations sent,** failed ones too: 60 at once, then one a minute.
- **Uploads under way:** 20, as nginx stores them unchecked.

**Backend:**

- **Live connections:** 10 per token, more are refused. Each may have 512 kB waiting, all 64 MiB.
- **Without a token:** 5 s; 250 per address, 400 in all.
- **Logins under way:** 200 per address; its oldest gives way.
- **Games:** 10 unfinished per account; finished ones beyond that end. They weigh at most 96 MiB per account, 192 in all.
- **Sizes:** question or type 128 kB, quiz 2 MB.
- **Joins:** 1000 per game, 240 a minute per address. Unconnected after 30 s gives the place back.
- **Quizzes:** 200 per account. More are kept.
- **Question types:** 50 per account, hidden included.
- **File space:** `MEDIA_USER_GB`, 10 unless set, uploads under way included.
- **Uploads at once:** 10, each holds a thread. The browser retries for up to 15 s, so 20 hosts get through.
- **Scans in a picture:** 20; libjpeg writes 18.

Wrong PINs: still 100 a minute per address.

**The address:** `$remote_addr`, IPv6 as /64; behind a proxy only with `TRUSTED_PROXY`, else everyone is one.

**People see** what to do. A WebSocket that nginx refuses has no code: "Connection lost", new tries.

## Tried

A prototype, 2 GB:

- 200 receiving the host's state ended it with 2 MB waiting each, not with 512 kB. 499 did; that takes 50 games.
- About 130,000 login pages in 15 s ended Keycloak: its [login sessions have no upper bound](https://www.keycloak.org/server/caching).
- 200 players from one address played.
- Behind a trusted proxy, addresses are [counted](https://nginx.org/en/docs/http/ngx_http_limit_conn_module.html) apart.

## Alternatives

- **Only totals:** one stranger could lock everyone out.
- **All in the backend:** does not protect Keycloak.

## Consequences

- Both nginx servers need two connections per player (`worker_connections`).
- **Left out:** attackers with many addresses (easy with IPv6), request rates in general, one account taking every upload place, and bots that know a PIN.
