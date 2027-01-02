# Browser tests

[Playwright](https://playwright.dev) tests that use the running stack as a player would. Start the stack as in the [README](../README.md), then run from the repository root:

```sh
docker compose run --rm --build e2e
```

It builds the test image and runs every test in `tests/` in a container on the stack's network. It does not start or restart the stack, so it tests what is running. For a second copy of the stack, add its `-p` name.

All the tests together log in and register from one address more often than [the limits](../docs/adr/0020-limits-against-misuse.md) allow. For a full run, raise them in the test stack, and name both files in each command until it is done:

```sh
docker compose -f compose.yaml -f e2e/compose.suite.yaml up -d
docker compose -f compose.yaml -f e2e/compose.suite.yaml run --rm --build e2e
docker compose up -d   # puts the limits back
```

Tests that write quizzes are a logged-in host's (`host.ts`): each worker registers one and removes it. The first account takes the quizzes that have no owner, so the tests refuse to run on a stack that has no account and has quizzes that the tests did not make: register your own account first, or test a second copy.

| Test | What it does with your data |
|---|---|
| `start-page.spec.ts` | Reads the database |
| `security-headers.spec.ts` | Reads pages |
| `links.spec.ts` | Turns fetching from links on, fetches from a stand-in for MeTube (`metube/`, started by `compose.suite.yaml`; without it the test is skipped), turns it off, and removes the quiz. The fetched file goes with the user |
| `media.spec.ts` | Registers a user, who uploads files, fetches them and deletes them, and removes the user |
| `join-and-lobby.spec.ts` | Creates a quiz, opens a game of it in the browser, joins and removes players, checks that the QR code is whole in low windows, and removes the quiz |
| `host-players.spec.ts` | Creates a quiz and games of it, joins and removes players, plays on the phone of one who was removed, and removes the quiz |
| `full-game.spec.ts` | Creates a quiz, plays it through in the browser with a host and five players, one of them in Swedish, and removes the quiz |
| `reading-bar.spec.ts` | Creates a quiz and a game with a long time to read, watches the bar that fills, also after a reload, and removes the quiz |
| `game-accounts.spec.ts` | Creates a quiz and games of it, joins as registered users and as guests, also with lost answers and an ended login, and removes the users, their saved games and the quiz |
| `host-screen.spec.ts` | Creates a quiz and a game, checks that nothing on the host’s screen moves when the options appear, a clue comes or the question closes, that six options do not make it scroll, and that picture answers keep their size under two flags, and removes the quiz |
| `leaderboard.spec.ts` | Creates a quiz and a game with 200 players who share first place, scrolls their list on the host’s screens and on a phone, and removes the quiz |
| `timing.spec.ts` | Creates a quiz, chooses its timing and that of two questions in the browser, plays it with a host and two players, and removes the quiz |
| `free-text.spec.ts` | Creates a quiz with a free text question in the browser, plays it with the host’s screen and two players, once with the host’s phone too, and removes the quiz |
| `pairing.spec.ts` | Creates quizzes with a pairing question, shows one on the host’s screen, plays one as a player who drags on a phone, and removes them |
| `media-game.spec.ts` | Uploads pictures and a sound, plays quizzes with them on the host’s screen and a phone, and removes the quizzes and the files. The question type with two pictures that it makes stays, hidden: types cannot be removed |
| `language-message.spec.ts` | Creates a quiz and a game, fails to load Swedish on the host’s screen and a phone, and removes the quiz |
| `history-questions.spec.ts` | Creates a quiz, plays it through by request with two players, reads how each question went in the host’s history, and removes the quiz |
| `winners.spec.ts` | Creates a quiz and a game, plays it with a host and two phones to the winners, joins anew with the nickname filled in, and removes the quiz |
| `login.spec.ts` | Registers users, logs in and out through the app, and removes the users and their accounts |
| `login-look.spec.ts` | Uses Keycloak’s own pages: their look, texts and ways back, without scripts, with late fonts and with large text; registers users and removes them |
| `account-pages.spec.ts` | Registers users and uses the pages around logging in, with a quiz that goes with its user |
| `accounts-journey.spec.ts` | Through the pages only: registers a host, who makes and hosts a quiz, and a player, plays with a guest too, reads both histories, and removes it all |
| `account.spec.ts` | Registers two users with a quiz each, deletes one account, and removes the rest |
| `live-connection.spec.ts` | Creates a quiz and a game by IP address, and removes the quiz |
| `quiz-authoring.spec.ts` | Creates a quiz in the browser, edits it and deletes it |
| `studio.spec.ts` | Makes a question in the studio with a picture, opens it again, plays it, and removes the quiz and the picture |
| `groups.spec.ts` | Makes a quiz with a question of three groups of answers by request, plays it with the host's screen and a phone, and on phones of 320 and 360 and in practice where words have no room two by two, and removes the quiz |
| `studio-flags.spec.ts` | Makes a question with flags in the studio, plays it on the host’s screen and a phone, by a shared link and in practice, reads the suggestions of flags at six widths, and removes the quiz |
| `flags.spec.ts` | Reads the files of two flags |
| `flag-names.spec.ts` | Makes a quiz with flags in every way by request, plays it in Swedish on the host’s screen and two phones, and removes the quiz. With `-e SHOTS=<directory>` it saves pictures of each screen |
| `flag-boards.spec.ts` | Makes a quiz of boards with six to eight pairs by request, shows them on the host’s screen and removes the quiz |
| `several-groups.spec.ts` | Makes a question with three groups of answers in the studio, opens it again, plays it on a phone, and removes the quiz |
| `design-game.spec.ts` | Creates a quiz of five questions with a design and a picture, plays it through with a host and three players, one in Swedish, with a reload and a lost connection, checks that no phone is sent what is right too early, and removes the quiz and the picture |
| `clues.spec.ts` | Creates a quiz with clues, plays it on two phones with a reload, changes it in the studio, and removes the quiz |
| `maps.spec.ts` | Creates a quiz, makes map questions in the studio and others by request, plays them on two phones by touch, and removes the quiz |
| `naming.spec.ts` | Plays a ready-made quiz as it is, a changed copy of it and typed answers on two phones by touch, and removes the quizzes that it made |
| `info-pages.spec.ts` | Creates a quiz, makes both kinds of info page in the studio on a phone, moves one and opens it again, and removes the quiz |
| `page-suggestion.spec.ts` | Creates a quiz, adds and declines suggested info pages, adds pages before a question and last, on a phone and a computer, and removes the quiz |
| `question-types.spec.ts` | Makes a question type in the browser, uses it in a quiz that it removes, and leaves the type hidden, as types cannot be deleted |
| `media-editor.spec.ts` | Creates a quiz with a picture in the browser, deletes a file on “Your files”, and removes the quiz |
| `quiz-layout.spec.ts` | Creates a long quiz, moves its questions and removes it: what is in view, scrolling, messages, typing and large text |
| `minus.spec.ts` | Creates a quiz with minus points, plays it with a host and a phone, and removes the quiz |
| `points-count.spec.ts` | Uploads three pictures, sets points by number right for a question in the studio, plays it on a phone, and removes the quiz and the pictures |
| `scale-years.spec.ts` | Makes a question with a year before Christ in the studio, plays it on a phone, and removes the quiz |
| `pages.spec.ts` | Creates a quiz with info pages, plays it with a host and two phones, with a reload and a join on a page, and removes the quiz. Its restart of the backend is in `restarts/`, run by `keycloak-test.sh` |
| `share.spec.ts` | Creates a quiz, shares it by a link, plays it as a guest, takes the guest off the leaderboard, and removes the link and the quiz |

A test that writes names what it makes `E2E … <random id>` and removes it, also when it fails, so tests can run repeatedly and side by side. It changes nothing else, but for the owner of quizzes that had none. A run that is interrupted can leave such a quiz or a test user behind.

## Many players at once

```sh
docker compose run --rm --build e2e node load.mjs
```

It is not a test and CI does not run it. It plays twelve questions with 100 simulated players through the frontend container and prints how long the game took to reach them, what came over the network, and how much the program itself was held up. No page is rendered, so a phone adds its own drawing time. Each game's host is a user that it registers, and deletes with its quiz, also after a failure; if the backend stays away for a minute, it names what is left. The games go on by themselves.

| Set with `-e` | Meaning |
|---|---|
| `PLAYERS`, `QUESTIONS` | Players in each game, and questions: 100 and 12 |
| `SPREAD` | The milliseconds in which nine in ten answer, 2000 unless set; 0 sends every answer at once |
| `GAMES` | Games at the same time, pressed on together |
| `PICTURE` | A JPEG or PNG in the container (mount it with `-v`): every question shows it, and every player downloads it each time |
| `FORWARDED=1` | Each game comes from an address of its own, as behind a proxy. The frontend must have `TRUSTED_PROXY` set to the stack's network |
| `RESTART=1` | At the second question it prints `RESTART NOW` and waits: then run `docker compose restart backend` |

One address may hold 500 live connections, and all together 1000: beyond that, players are refused, and the program says how many.

## Keycloak

```sh
e2e/keycloak-test.sh
```

Like the proxy test below, it starts a stack of its own, `sunquizzed-keycloak-test`, and removes it. As the administrator it closes registration, and tries every way to still register. It fails the step that makes Keycloak's database, resets a password, changes the client secret and the administrator password, restarts the backend in the middle of a login, kills it in the middle of a game, which is then played to the end, gives values that must be refused, and plays a game without Keycloak, hosted by someone who logged in before it stopped. Without Keycloak from the start, nobody can host, and the test checks what a player meets. Its steps are in [`restarts/`](restarts/).

## The app's one image

```sh
e2e/hosting-test.sh
```

It builds [`hosting/`](../hosting/) and starts it with `docker run`, beside an unchanged PostgreSQL and Keycloak, behind the HTTPS proxy below, and removes it all. The app runs under a user id of the test's own. It covers `keycloak-files`, invites, login, the administrator's work, an upload, full games, `docker stop` with a game running, and what ends the container.

## Behind an HTTPS proxy

```sh
e2e/proxy-test.sh
```

It needs no running stack: it builds and starts one of its own, with [an HTTPS proxy](https-proxy/) with a self-signed certificate in front, runs the tests in `proxy/` and removes it all. Nothing is published on this machine, and the project is named `sunquizzed-proxy-test`, or `<COMPOSE_PROJECT_NAME>-proxy-test`. The tests run twice, without `TRUSTED_PROXY` but with `PUBLIC_URL`, and the other way round. A last run, without that proxy, makes nginx hold back the upgrade to WebSocket (`noupgrade/`), and the pages say that the live connection does not get through. The first two cover the host names that are accepted, login and logout through the proxy, and limits by address, also with IPv6 addresses that a second, plain port of the proxy lets a test claim. With `TRUSTED_PROXY`, one goes the whole way from asking for an invite, approved by the administrator, to an account. To see within seconds that a quiet WebSocket stays open, [a script](short-proxy-timeout.sh) gives the rest of nginx a timeout of 4 s in these tests.

To upgrade Playwright, change the version in both `package.json` and `Dockerfile`, then update the lock file from this directory:

```sh
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/e2e -w /e2e \
  node:26.15.1-trixie-slim npm install --package-lock-only
```
