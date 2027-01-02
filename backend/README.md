# Backend

Spring Boot application. Run these commands in `backend/`.

## Build and test

The tests start PostgreSQL with Testcontainers, so they need access to Docker. On Linux, in a container:

```sh
docker run --rm --network host --user "$(id -u):$(id -g)" \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  -v /var/run/docker.sock:/var/run/docker.sock -v "$PWD:/build" -w /build \
  -e HOME=/tmp -e MAVEN_USER_HOME=/tmp/m2 \
  eclipse-temurin:25.0.5.1_2-jdk-noble ./mvnw -B -Dmaven.repo.local=/tmp/m2/repository verify
```

With Java 25 installed, `./mvnw verify` is enough.

## Modules

Running games are played in memory and saved to the table `saved_game` as they go, without the answers to an open question ([ADR 0021](../docs/adr/0021-saving-running-games.md)). Never run two backends on one database.

`questiontype` holds the question types, building blocks and designs (`Asks`, one class per `do`), `quiz` the quizzes and questions, `game` the live games, `result` the finished ones, `practice` practising alone, `share` quizzes shared by a link, `media` the uploaded files, `flag` the flags that come with the app, `link` what MeTube fetches from a link ([the contract](../docs/contracts/links.md)), `map` the files of the studio's map ([made by a script](../scripts/map/README.md)), `account` login and access, also the administrator's, `admin` the administrator's view of users. A new path needs a rule in `account/SecurityConfiguration` (under `/api/admin` in `adminRules`), or it is not found; `AccessTest` lists every path. A new block is a component that implements `ContentBlock`, `InputBlock` or `ScoringBlock`; it is found by its name in a type.

`ModuleBoundariesTest` keeps the modules apart. A type that another module is to use, and the owner of a new table, are added to the lists at its top.

## Image

`docker build -t sunquizzed-backend .` builds the application without running the tests.

## Configuration

| Variable | Default |
|---|---|
| `DB_HOST` | `localhost` |
| `DB_PORT` | `5432` |
| `DB_NAME` | `sunquizzed` |
| `DB_USER` | `sunquizzed` |
| `DB_PASSWORD` | empty |
| `PUBLIC_URL` | empty: see [Settings](../README.md#settings) |
| `LOG_FORMAT` | empty, for text; `ecs` for JSON lines |
| `KEYCLOAK_URL` | `http://keycloak:8080`: Keycloak as the backend reaches it |
| `KEYCLOAK_CLIENT_SECRET` | empty: the secret of the client `sunquizzed`, needed to log in |
| `METUBE_ADDRESS` | empty: no fetching from links, see [From a link](../README.md#from-a-link) |
| `MEDIA_PATH` | `/var/lib/sunquizzed/media`: where uploaded files are written. Set it to run outside the image |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | empty: no administrator ([ADR 0024](../docs/adr/0024-the-administrator.md)); the password needs 15 characters |
| `MEDIA_IMAGE_MB`, `MEDIA_SOUND_MB`, `MEDIA_VIDEO_MB`, `MEDIA_TOTAL_GB`, `MEDIA_USER_GB` | 5, 5, 50, 100, 10: see [Media files](../README.md#media-files) |

`X-Forwarded-For`, `-Proto`, `-Port` and `-Host` are believed from any private address, so only the frontend's nginx or another proxy that sets or removes them may reach the backend. Compose does not publish its port.

The application listens on port 8080. It needs the database to start.

## What is checked at start

The last line of the log says why the app did not start: an `https` `PUBLIC_URL` with `DB_PASSWORD` or `KEYCLOAK_CLIENT_SECRET` missing or the development default (`StartCheck`, before anything reaches the database), or what is wrong with the database. `DB_PASSWORD`, like the other secrets, is taken as it is written, also with `${` in it.

Keycloak is checked in the background, and nothing waits for it (`KeycloakCheck`). Each fault gives one line that starts with `Keycloak check:`, once it has lasted 30 seconds; no answer at all, only 2 minutes after the start. It is checked every 10 seconds, after such a line every minute, until all is right, and then no more.

| Endpoint | Meaning |
|---|---|
| `GET /api/info` | `{"message": "...", "mapVersion": "..."}` |
| `GET /api/map/<mapVersion>/...` | [The map's files](../scripts/map/README.md) |
| `/api/login/keycloak`, `/api/account`, `/api/logout` | Accounts, see [the contract](../docs/contracts/accounts.md#accounts) |
| `/api/quizzes`, `/api/question-types` | Quiz authoring, see [the contract](../docs/contracts/authoring.md#quizzes) |
| `GET /api/flags` | The flags that come with the app, see [the contract](../docs/contracts/studio.md#flags) |
| `/api/ready-quizzes` | The quizzes that come with the app, see [the contract](../docs/contracts/studio.md#quizzes-that-come-with-the-app) |
| `/api/registration`, `/api/invite`, `/api/invites`, `/api/invite-requests`, `/api/admin/...` | Registration, invites and the administrator, see [the contract](../docs/contracts/admin.md) |
| `/api/games`, WebSocket `/api/live` | Live games, see [the contract](../docs/contracts/live-game.md) |
| `/api/practice` | Practising alone, see [the contract](../docs/contracts/alone.md#practice) |
| `GET /api/results/...` | History of finished games, see [the contract](../docs/contracts/accounts.md#history) |
| `GET /api/openapi` | The OpenAPI document of `/api`, generated from the code |
| `GET /actuator/health/liveness` | 200 while the process works |
| `GET /actuator/health/readiness` | 503 while the database is unreachable |
| `GET /actuator/prometheus` | Metrics. Like all of `/actuator`, not served through nginx |
