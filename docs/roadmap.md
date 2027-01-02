# Roadmap

## Goal

A multiplayer quiz game that anyone can host on their own server, and that friends can reach online. MIT license.

- The host controls the pace; everyone answers simultaneously; a leaderboard is shown between questions.
- Players join by PIN and nickname, as guests or logged in. One account can host and join.
- Players can be anywhere, not only on the host's network.
- Calm and clean.
- Accounts log in through a trusted JWT issuer (Keycloak):
  - **Creating one:** registration is open, by requested invite, or closed, as online at first. An invite always works; users given some can invite others. The administrator approves requests and resets passwords.
  - **Needed for:** creating quizzes and hosting. Quizzes from before login go to the first account that logs in.
  - **History:** players see their own games with date, quiz, place, points and which questions they got right. Hosts see the results of games they hosted, guests included. Accounts can be deleted.
  - **Deleting:** a player's place and points stay for the host, without name and answers. A host's quizzes go; players with accounts keep their history.
  - **Passwords** may cross a local network unencrypted, with a warning in the README. Online use requires HTTPS.
- Questions are built from blocks made by developers. In the studio a question has a design of its own, and a new layout is shared as a type unless the host says no.
- "Select all that apply" gives points only for exactly the correct options, never for a partly correct answer.
- Every answer is confirmed with a button.
- A correct answer gives 50–100 % of max points depending on speed. Timing is optional; without a time bonus a question gives 1 point by default.
- The question is shown before the answers appear and the clock starts: 3 seconds, or what the host sets for that question.

## Milestones

Current: M20

| Id | Milestone | Done when | State |
|---|---|---|---|
| M1-M6 | The base | Separate devices play a quiz that a host wrote, with accounts, history, media and own question types | done 2026-12-29 |
| M7 | Production readiness | Metrics, logs, backup, limits, security review, load test | done 2026-12-30 |
| M9 | Online at home | Works behind any HTTPS proxy; an administrator manages it | done 2026-12-30 |
| M10 | Easy to host | From finished images on a home server, friends play over the internet | built, waits for a game with friends |
| M11 | Question studio | A host designs, tries and plays a question made of areas | done 2026-12-30 |
| M12 | More building blocks | Maps, scales, dragging, typing and clues work in any design | done 2026-12-30 |
| M13 | One kind of question | Sound and video, also by link, work in any design | in 1.6.0, user tries it |
| M14 | Play on your own | A user practises a quiz alone, or shares one by a link | in 1.6.0, user tries it |
| M15 | Help, and Google | The app and a manual explain hard choices; login with Google can be turned on | in 1.7.0, user tries it |
| M16 | What the first use showed | Results per question, winners on phones, clear errors, quicker practice | in 1.8.0, user tries it |
| M17 | Scales and points | A scale shows when Cleopatra died; the host sets what each answer, or number right, gives | in 1.9.0, user tries it |
| M18 | Flags, and several choices | A host plays a flag quiz, and one question asks for country, capital and flag, each with options | in 1.10.0, user tries it |
| M19 | Always confirm | A button sends every answer; closing names the flags | in 1.11.0, user tries it |
| M20 | Info pages | A page between questions opens a section or explains what comes | in progress |

Later milestones and ideas (also M8): `docs/backlog.md`.

## Not in scope

Native apps, payments, and host-written code.
