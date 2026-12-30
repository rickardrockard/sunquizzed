# 0004: Toolchain versions and frontend translation

Status: accepted when merged (2026-12-26)

## Context

Every task must build on the same supported versions. Players are Swedish; the interface is written in English first and Swedish is added by M3.

## Decision

| Tool | Version | Free support ends |
|---|---|---|
| Java (Temurin) | 25 LTS | [Sep 2033 or later](https://adoptium.net/support) |
| Spring Boot | 4.2.1 | [Dec 2027](https://api.spring.io/projects/spring-boot/generations) |
| Maven, through the wrapper | 3.10.3 | [not stated](https://maven.apache.org/download.cgi) |
| Node | 26.15.1 LTS | [Apr 2029](https://github.com/nodejs/Release#release-schedule) |
| Angular | 22.3 | [Jun 2028](https://angular.dev/reference/releases) |
| TypeScript | 6.0.3 | follows Angular |
| PostgreSQL | 18.7 | [Nov 2030](https://www.postgresql.org/support/versioning/) |

Vendors document [Boot 4.2 with Java 17-27](https://docs.spring.io/spring-boot/system-requirements.html) and [Angular 22 with Node 26 and TypeScript 6.0](https://angular.dev/reference/versions), so not TypeScript 7.

- **Backend tests:** JUnit and [Testcontainers](https://java.testcontainers.org/), in the versions Boot manages.
- **Frontend tests:** [Vitest](https://angular.dev/guide/testing) 5.1 and jsdom 31, Angular's default; [angular-eslint](https://github.com/angular-eslint/angular-eslint) 22.9.
- **Browser tests:** [Playwright](https://playwright.dev/docs/docker) 1.66.1; package and image versions must match.
- **Images:** `eclipse-temurin:25.0.5.1_2-jdk-noble` (build) and `-jre-noble` (run), `node:26.15.1-trixie-slim`, [`nginx:1.30.9-alpine`](https://nginx.org/en/download.html), `postgres:18.7-trixie`, `mcr.microsoft.com/playwright:v1.66.1-noble`.
- **Translation:** [ngx-translate](https://github.com/ngx-translate/core) 18.2 with one JSON file per language and English as fallback.

Patch and minor updates need no new ADR.

## Alternatives

- **Angular's built-in i18n** adds no library, but it [builds one copy of the app per language](https://angular.dev/guide/i18n/merge) and keeps the source text in templates, which our architecture forbids.
- **Transloco** also fits, but has about a third of ngx-translate's weekly npm downloads.
- **Java 21 and Node 24** are supported for a shorter time.
- **PostgreSQL 19** is one month old, and [Flyway](https://documentation.red-gate.com/flyway/reference/database-driver-reference/postgresql-database) lists 18 as its newest verified version.
- **`nginx-unprivileged`** was at 1.30.6 and lacked later security fixes.

## Consequences

- Spring Boot needs an upgrade before 2028. nginx stable moves to a new branch about once a year.
- The nginx configuration must listen on a port above 1024 and write only to `/tmp`.
- Backend tests in a container need access to the Docker socket.
- From version 18, the PostgreSQL volume is mounted at [`/var/lib/postgresql`](https://hub.docker.com/_/postgres), not `/var/lib/postgresql/data`.
