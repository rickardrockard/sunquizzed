# Roadmap

## Goal

A multiplayer quiz game that anyone can host on their own server, and that friends can reach online. Published under the MIT license.

- The host controls the pace; everyone answers simultaneously; a leaderboard is shown between questions.
- Players join by PIN and nickname, as guests or logged in. One account can host and join.
- Players can be anywhere, not only on the host's network.
- The theme is calm and clean.
- Accounts log in through a trusted JWT issuer (Keycloak):
  - **Creating one:** registration is open, by requested invite, or closed, as online at first. An invite always works; users given some can invite others. The administrator approves requests and resets passwords.
  - **Needed for:** creating quizzes and hosting. Quizzes from before login go to the first account that logs in.
  - **History:** players see their own games with date, quiz, place, points and which questions they got right. Hosts see the results of games they hosted, guests included. Accounts can be deleted.
  - **Deleting:** a player's place and points stay for the host, without name and answers. A host's quizzes go; players with accounts keep their history.
  - **Passwords** may cross a local network unencrypted, with a warning in the README. Online use requires HTTPS.
- Questions are built from blocks made by developers. In the studio a question has a design of its own, and a new layout is shared as a type unless the host says no.
- "Select all that apply" gives points only for exactly the correct options, never for a partly correct answer.
- "Pick one" is answered with one press.
- A correct answer gives 50–100 % of max points depending on speed. Timing is optional; without a time bonus a question gives 1 point by default.
- The question is shown before the answers appear and the clock starts: 3 seconds, or what the host sets for that question.

## Milestones

Current: M13

| Id | Milestone | Done when | State |
|---|---|---|---|
| M1 | Walking skeleton | `docker compose up` serves a page with data from the database | done 2026-12-27 |
| M2 | Quiz authoring | A host writes a quiz in the browser | done 2026-12-27 |
| M3 | Live game | Host and players on separate devices play a full quiz, in Swedish or English | done 2026-12-28 |
| M4 | Accounts | Users log in through Keycloak; one account hosts and plays, with a history; guests still join | done 2026-12-29 |
| M5 | Free text and media | Optional timing, free text questions that the host judges, and uploaded image, video or audio work in a live game | done 2026-12-29 |
| M6 | Host-defined questions | A host combines blocks into a question type that any host can reuse | done 2026-12-29 |
| M7 | Production readiness | Metrics, logs, backup, rate limits, a security review and a load test | done 2026-12-30 |
| M9 | Online at home | Works behind any HTTPS proxy; an administrator manages invites, users and quizzes | done 2026-12-30 |
| M10 | Easy to host | On a home server, from finished images, with an own PostgreSQL and Keycloak, friends play over the internet | built 2026-12-30, waits for a game with friends |
| M11 | Question studio | A host designs a question type from areas with text and images, tries it, and plays it by clicking | done 2026-12-30 |
| M12 | More building blocks | Maps with pins, scales, dragging, typing, and clues for fewer points work in any design | done 2026-12-30 |
| M13 | One kind of question | Sound and video, whole or in parts, uploaded or by link, work in any design; older questions are designs too | current |
| M14 | Play on your own | A user practises a quiz alone, then shares one by a link with a scoreboard | after M13 |

Later milestones and ideas (also M8): `docs/backlog.md`. Delete what is done.

## Not in scope

Native mobile apps, payments, and running host-written code.
