# Roadmap

## Goal

A multiplayer quiz game that anyone can host on their own server, and that friends can reach online. Published under the MIT license.

- The host controls the pace; everyone answers simultaneously; a leaderboard is shown between questions.
- Players join by PIN and nickname, as guests or logged in. One account can host and join.
- Players can be anywhere, not only on the host's network. The app goes online after a security review.
- The interface has a calm and clean default theme, and more themes can be added later.
- Accounts log in through a trusted JWT issuer (Keycloak):
  - **Creating one:** registration is open, by requested invite, or closed, as online at first. An invite always works. The administrator approves requests and resets forgotten passwords.
  - **Needed for:** creating quizzes and hosting. Quizzes from before login go to the first account that logs in.
  - **History:** players see their own games with date, quiz, place, points and which questions they got right. Hosts see the final results of games they hosted, guests included. Users can delete their account themselves.
  - **Deleting:** a player's place and points stay for the host, without name and answers. A host's quizzes go; players with accounts keep their history.
  - **Passwords** may cross a local network unencrypted, with a warning in the README. Online use requires HTTPS.
- Questions are built from blocks made by developers. Every combination of blocks is stored as a question type with a generated id, and every question refers to one. Types are shared with everyone by default; keeping one private may come later.
- "Select all that apply" gives points only for exactly the correct options, never for a partly correct answer.
- "Pick one" is a type of its own, answered with one press.
- A correct answer gives 50–100 % of max points depending on speed. Timing is optional.
- The question is shown before the answers appear and the clock starts: 3 seconds, or what the host sets for that question.

## Milestones

Current: M10

Each milestone is something the user can try.

| Id | Milestone | Done when | State |
|---|---|---|---|
| M1 | Walking skeleton | `docker compose up` serves an Angular page with data from PostgreSQL through Spring Boot; CI tests it | done 2026-12-27 |
| M2 | Quiz authoring | A host can write a quiz with multiple choice and true/false questions in the browser | done 2026-12-27 |
| M3 | Live game | A host and players on separate devices play a full quiz, with time bonus, leaderboard and reconnect, in Swedish or English | done 2026-12-28 |
| M4 | Accounts | Users log in through Keycloak; the same account hosts, seeing only its own quizzes, and plays; guests still join. Accounts have a history | done 2026-12-29 |
| M5 | Free text and media | Optional timing, free text questions, where the host judges the answers as they come in, and uploaded image, video or audio as stimulus, work in a live game | done 2026-12-29 |
| M6 | Host-defined questions | In the browser, a host combines building blocks into a question, including one of pairing items, and finds it as a type that any host can reuse | done 2026-12-29 |
| M7 | Production readiness | Metrics, logs, health checks, backup, rate limits, a security review and a load test | done 2026-12-30 |
| M9 | Online at home | The app works behind any HTTPS proxy; an administrator approves invites and manages users and quizzes; a security review covers what is new | done 2026-12-30 |
| M10 | Easy to host | On a home server, from finished images and without Compose, with an own PostgreSQL and Keycloak, friends play over the internet; Google login is possible; the app is published | current |

Notes for later milestones, and unplanned ideas, are in `docs/backlog.md`. Read it when splitting a milestone, and delete what has been dealt with.

M8, a cluster, is in the backlog.

## Not in scope

Native mobile apps, payments, and running host-written code.
