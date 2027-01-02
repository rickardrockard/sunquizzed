# The stack, for another project

What Sunquizzed is built with, written so that a new project can be told: "Use the stack in this file." The versions are those of 2 January 2027. Let the new project look up the newest supported ones, and keep the choices.

## In short

An Angular app and one Spring Boot application, with PostgreSQL, and Keycloak for login. nginx is in front of it all. Everything is built, tested and run in Docker, and released as an image on GitHub.

```
browser ── nginx ──┬── /          Angular, static files
                   ├── /api       Spring Boot ── PostgreSQL (live updates: /api/live)
                   └── /auth      Keycloak ───── PostgreSQL (own database and role)
```

## What and which version

| Part | Choice | Version |
|---|---|---|
| Language, backend | Java, Eclipse Temurin | 25 LTS |
| Framework, backend | Spring Boot: Web MVC, WebSocket, Security (OAuth2 client), JDBC, Actuator | 4.2.1 |
| Build, backend | Maven through its wrapper | 3.10.3 |
| Database | PostgreSQL | 18.7 |
| Migrations | Flyway | as Spring Boot sets |
| API description | springdoc-openapi, without Swagger UI | 3.3.1 |
| Metrics | Micrometer for Prometheus | as Spring Boot sets |
| Language, frontend | TypeScript | 6.0 |
| Framework, frontend | Angular, with Signal Forms and RxJS | 22.3 |
| Build, frontend | Angular CLI and npm, on Node LTS | Node 26.15 |
| Live updates | STOMP over WebSocket: `@stomp/stompjs`, and Spring's simple broker | 7.5 |
| Translation | `@ngx-translate/core`, one JSON file per language | 18.2 |
| Styles | Plain CSS with variables as the theme; no component library | |
| Login | Keycloak | 26.8 |
| Web server | nginx, stable | 1.30 |
| Tests, backend | JUnit, Testcontainers with a real PostgreSQL, ArchUnit | ArchUnit 1.5 |
| Tests, frontend | Vitest with jsdom | 5.1, 31 |
| Tests, browser | Playwright | 1.66 |
| Style checks | ESLint with angular-eslint, Prettier | 10, 3.8 |
| Running | Docker Compose | |
| CI and releases | GitHub Actions, GitHub Container Registry | |
| Updates, known faults | Dependabot each week, Grype each week on the published image | |

## Choices worth keeping

**Backend**
- One application in modules by feature, not microservices. A module uses only another's public services, and ArchUnit checks it.
- SQL through Spring's `JdbcClient`, no JPA or Hibernate. What varies in shape is stored as `jsonb`, which the server validates.
- The database changes only by Flyway. A merged migration is never edited.
- Errors are `application/problem+json` with a fixed `code`, which the frontend translates.
- Two people who edit the same thing: a version number, and an outdated change is refused.

**Login**
- The backend logs in with Keycloak (OpenID Connect, code flow with PKCE). The browser holds only cookies, never a token.
- Keycloak is behind the same address, under `/auth`, with only its login pages open.

**Frontend**
- For the phone first. Every text is a translation key, and a test fails if a language lacks one.
- Colours, fonts and spacing only from theme variables, checked by the linter. Nothing is loaded from other services.
- A limit on the first download, which fails the build.

**Running**
- Nothing but Docker is needed on the machine: the builds run in containers too.
- Containers run as any user that is not root. The image is built for amd64 and arm64.
- Images and GitHub Actions have fixed versions, Actions by commit.
- For those who host it themselves: one image with nginx and the backend, beside a PostgreSQL and a Keycloak of their own.

**Tests and releases**
- Each change has a pull request, a review and green CI: unit tests, the whole stack with Playwright, an HTTPS proxy, Keycloak, and an installation with backup and restore.
- A tag `vX.Y.Z` tests, builds and publishes the image. `CHANGELOG.md` must have that version.

## Leave out what is not needed

- **No accounts:** leave out Keycloak. It takes about 580 MB of memory and much of the work of running the app.
- **Nothing live:** leave out WebSocket and STOMP.
- **One language:** keep the translation keys anyway if another may come.
- **Several servers from the start:** the simple broker, and running state in memory, allow one backend only.

## To paste into the new project

> Use the stack and the choices in `tech-stack.md`. Look up the newest supported version of each part first, and check that they work together. Leave out Keycloak if the app needs no accounts, and WebSocket if nothing is live. Ask me before you swap a part for another.
