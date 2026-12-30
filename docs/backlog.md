# Backlog

Notes for planned milestones, and ideas that are not planned. The user decides when an idea moves to the roadmap.

## Turn GitHub's checks on: when the repository is public

Decided by the user (2026-12-30). At the same time, turn on "Private vulnerability reporting" (Settings, Security), which `SECURITY.md` refers to.

1. `gh api -X PUT repos/rickardrockard/sunquizzed/actions/permissions -F enabled=true -f allowed_actions=all`
2. Make a ruleset "main: green checks" for `main`, active: changes only by pull request, squash merges, no force-push or deletion, and every job of `ci.yml` as a required check, on an up-to-date branch.
3. `gh workflow run ci.yml` runs all jobs on `main`. `images` must pass with Buildx.
4. Verify with small pull requests:
   - A draft runs nothing. Marked ready, it cannot be merged until the new checks finish.
   - A change in `docs/` runs only `check`, and can be merged. One in only `frontend/README.md` runs `frontend`.
   - A failed job blocks the merge, and so does a failed `check`.
   - A merge runs no tests on `main`, and the next pull request finds its caches.
5. In `docs/process.md`: remove the section on tests that run locally. GitHub then makes the one full run instead of the reviewer. Authors open pull requests as drafts, and mark them ready when they want the checks: a full run takes about 20 minutes of machine time.

## Notes for later milestones

- From going online (M9), not planned:
  - the upload speed at home: a 300 kB image to 200 players takes about 5 s at 100 Mbit/s and 24 s at 20 Mbit/s. A smaller copy for phones can be made from the stored image
  - worth a review of their own: attacks from very many addresses; keeping system packages in the images up to date; unusual sound and video files; privacy law, which matters if a school uses the app
  - `e2e/https-proxy/nginx.conf` says 15m "as README.md says to", which is 20m now
- Media, if it is asked for: converting video on the server, and a smaller copy of images for phones where the uplink is slow.
- Two tabs that press Join at the same instant become two players (unlikely; the host can remove one).
- Two rules work but have no test: a held Enter does not confirm a removal (`player-list.ts`, `once`), and no message about a failed removal for a player who is gone after all (`host-game.ts`, `failure`).
- Cosmetic, from the check of M3: at 1280x720, two messages on a host's screen that has lost its connection hide part of the fifth row of the leaderboard; and a double-click on a cross just after the list of players opens selects a name as text.
- The bar before the answers is 93-97 % full, not quite full, when they appear, and moving it costs a slow phone more than needed (`timeline.ts`).
- Let `scripts/project.py check` fail when a workflow uses an action that is not pinned to a commit.
- A guest who logs in during a game does not get that game in their history, and nothing says so. The user accepted this for now on 2026-12-29.
- If the first account request fails, the title typed for a new quiz can be seen by the next user of the same browser (rare). So can a rename that is still being saved when the user changes (`quiz-list-page.ts`, `rename()` and `send()`).
- Logging in (all rare or small):
  - Registration tells when a name is taken, and a locked name is answered faster.
  - `LoginRequests.java:32` and `SecurityConfiguration.java:307` should point to ADR 0013, not 0012.
  - No test notices if the limit of 50 waiting requests or the call to `requests.failed` is removed.
  - A second tab can still be told that login failed if the first takes over 10 s, arrives over 3 s later, or 50 requests already wait.
  - Keycloak stays "healthy" if its extension for the language fails while in use; the login page then answers 500.
- From the final check of M4: the warning about a running game before an account is deleted shows only in the browser that hosts it; and the README's `reset-password` command does not mention `-p <name>` for a second copy.
- In a narrow host window (390x800, four options), the line about extra points makes the screen scroll about 35 px (`host-question.ts`).
- Free text (all small or rare):
  - With the judging list scrolled to its end, rows jump when "Connection lost" goes away (`judging-list.ts:84`): a press at that moment can rule on the row above. It shows, and can be changed.
  - A phone that misses states while another host screen rules can keep showing the old ruling (`judging-list.ts:282`).
  - With the keyboard up and the connection lost, the message covers the send button until the player scrolls (`player-answering.ts:100`).
  - No test fails without the fit to the keyboard (`free-text-answer.ts:136`), or without the check that a draft belongs to this player (`answer-sender.ts:182`).
  - A quiz may list both "Oslo" and "oslo", and players then see both. The editor could drop repeats.
  - A player who reconnects while a question is open can see from `revision` that something changed, but not what.
  - Not tried on a real phone with a real keyboard: ask the user when the milestone is shown.
- In the editor, an upload is dropped without a message in two rare cases: started while a save is on its way, or running in an otherwise unchanged question when the host presses "load latest" (`save()` and `reconcileDraft()` in `quiz-editor.ts`; read in the code, not reproduced).
- The server refuses pictures over 12 million pixels, and a 12-megapixel phone photo (4032 x 3024) is 12.19 million (`Images.java`). The editor shrinks pictures first, so it matters only for uploads that go past it.
- `ng serve` does not serve `/media/`: uploaded files show only on the Compose stack.
- On the big screen, a two-line question with a picture and six answers of about 60 characters each needs 130-140 px of scrolling, so the last row starts out of sight. 11 other combinations fit.
- From the final test of M5 (2026-12-29, passed):
  - The history lists only the quiz's accepted answers, not those that the host accepted during the game. The player's own answer shows as right.
  - For up to a minute after a quiz is deleted, "Your files" still lists its files, as unused.
  - After a reload of the big screen during a video, the host must press play (the browser's rule).
  - On a 360x640 phone, a picture and four answers need a little scrolling.
  - Video with sound is not proven in Safari: Playwright's WebKit stopped such a clip after 0.1 s, also outside the app. Ask the user to try an iPhone.
- The player's page on larger screens:
  - With the keyboard of a tablet up, the empty bar of a question with a picture takes 88 px of the little height left.
  - With six options, a two-line question and 768 px of height, the content is 10 px higher than its area; all is still in view.
  - The result page has much empty space on a computer: only its column became wider.
- One host who saves two questions with the same file at the same moment can get `internal_error` for one of them, a deadlock; trying again works. To fix it, `QuizService.withFiles` must lock files in name order and `MediaRepository.lockForUse` take `FOR NO KEY UPDATE`.
- Two texts in a pairing list that differ only by an invisible character pass as different (`PairingBlock.checkList`, not tried).
- Question types in the browser: on `/question-types`, Escape or leaving the page drops a half-filled form without asking; and no test covers that a dialog steps aside at login and comes back (`app-dialog`, tried by hand).
- Pairing for the host:
  - When the question closes, the rows move up 17-25 px, as the line above them wraps while it is open. `.title` could span all columns (`pairing-board.ts`).
  - Choosing "Match pairs" and pressing Cancel with nothing written asks whether to discard changes, as the random ids always differ (`dirty()` in `question-draft.ts`).
  - In a 390x800 host window with a picture, six pairs scroll 41-82 px.
- Several files, and files with pairing:
  - With six pairs, a picture on the big screen shrinks to about half when the pairs appear: the number of pairs is not known while the question is read.
  - On a host's screen of 1366x625, a video with a sound covers a little of a two-line question and of "Play sound", and a picture is 127x95 beside one sound and 40x30 beside two.
  - Several sounds are all called "Sound", without numbers. A portrait picture stands much taller than a landscape one beside it.
  - If the first sound fails to load and the connection returns while another plays, the first starts by itself and pauses the other.
- Pairing for the player (`pairing-answer.ts`): a screen reader hears "Swapped" also when the swap was refused as too early, and a cancelled second finger on another item ends the first finger's drag.
- From the final test of M6 (2026-12-29): a type can be renamed to the name of a built-in one; fixed options that differ only in upper and lower case make a second type; and the question before an account is deleted does not say that its question types stay.
- While Keycloak is down, each try to finish a deletion logs a full stack trace beside its one-line warning, every 30 seconds per user (`Keycloak.delete`).
- Logs: the frontend's health check writes a line every 10 s (`access_log off` for it), each request that fails while the database is down logs a full stack trace, and nginx's error log holds the login code while the backend is down (not usable without the browser's cookie).
- Rare: after scrolling down in a wide window, zooming in, scrolling to the top and zooming out, the page jumps to the old place (`ui/shell.ts`).
- The limit of 20 characters in nicknames counts one family emoji as many.
- Restore: a port that is taken shows only after the data is restored, with a hint about Keycloak's password; and files uploaded while a backup runs come back without a row in the database, so nothing removes them.
- "a button that cannot be used says why where it is pressed" (`quiz-layout.spec.ts:407`) failed once by chance on 2026-12-29, "Element is outside of the viewport", on a very busy machine. If it happens again, make the test steady.
- The first download is about 495 kB, and the build fails above 505. What a player does not need before the first question goes in a lazy page.
- Saved games: `lost-accounts.sql` does not clean `saved_game` (name and answers stay 24 hours at most); `ResultSaver.stop` still logs that results "are lost"; and after a kill within half a second of a game's end, a ruling changed at the last question does not reach the history.
- Limits: count request bodies on all `/api` paths, not only uploads; and the README could advise a large group to register beforehand, as 60 can at the same moment from one address and then one a minute.
- One account can take all 10 places for uploads, so others cannot upload while it keeps at it. The rest of the app goes on.
- A tab refused with `too_many_connections` always needs a press; one try of its own when the phone wakes would spare it.
- The administrator's page (`frontend/src/app/admin/`, all rare):
  - A list read before an approval, but arriving after it, shows "Approve" again; pressing it makes a new link without asking, so one already sent stops working (`load` in `admin-invites.ts`). Fix this one first.
  - A question that is open when its row disappears in a refresh does nothing on "Yes", without a word (`namesOf` in `admin-invites.ts`).
  - The login button stays at "Logging in…" if the browser refuses the cookie (`admin-login.ts`).
  - A logout whose answer is lost says "You are still logged in", though it may have worked.
- Hidden question types: a host who makes a type equal to one that the administrator has hidden shows it again for everyone.
- From a review, both unlikely: the registration form stays blank until a reload if the connection is lost just as it asks whether one may register (`footer.ftl`, no `catch`); and on a very slow server, where the hook of `settings-check` starts more than 5 s after its container, a safe `docker compose up` stops with Docker's own error, and works when tried again.
- From writing the guide: `docker compose down` can give the app's network a new address, so that `TRUSTED_PROXY` is wrong and logging in fails until it is set again; a fixed subnet in `compose.yaml` would prevent it, but may collide with one that the server has. And SWAG's fail2ban can block a visitor who opens pages that need a login five times in 10 minutes, as the app answers 401; another answer to a guest would prevent it.
- With an https `PUBLIC_URL`, logging in also works on the plain port of the local network, where passwords cross unencrypted. The guide says not to use it.
- Choosing who proves a login, including Google. The user chose the first of these two (2026-12-30), after M11; the second stays an idea:
  - "Log in with Google" and the like beside the password, through Keycloak, which has this built in. To work out: the ways past nginx that it needs, invites (a first login with Google must not get past them), the link to an account that exists, and what the administrator's password reset means for such a user.
  - Another issuer (OpenID Connect) instead of Keycloak, such as Authentik, Authelia or Google alone, so that Keycloak need not run. Larger: registration, invites, password reset, unlocking and deletion use Keycloak's own pages and interface.
- Easy to host (M10; decided by the user, 2026-12-30):
  - It is published for others to host, under the MIT license. The official guide says what the app needs of any reverse proxy and assumes no product; pages about one product are examples.
  - It runs from finished images without Docker Compose. An own PostgreSQL and Keycloak, named by environment variables, are the default. Compose stays as the quick way to get everything.
  - Still to do: publishing images from a version tag; after M11 (user, 2026-12-30), login with Google and a Keycloak with an address of its own. See ADR 0026.
- `hosting/backup.sh` and `restore.sh` (all rare): neither compares `--postgres` with the app's `DB_HOST`, so a wrong name goes unnoticed if that server has the same databases; a nightly backup that runs during a restore can save a half restored database as a good one; and a restore drops a database before its dump is restored, so that after a failure only the backup is left.
- From a review: with Compose, a restarted backend can give about 3 s of extra 502, on hosts whose DNS is slow to say no to unknown names (the one image is not affected); and if a later Keycloak leaves `bruteForceProtected` out of its answer, the log would wrongly say that the lock is off (`KeycloakDiagnosis.checkClient`).
- **Try a quiz** (asked for by the user, 2026-12-30): the host opens a preview of a quiz that they made and plays it as a player would, alone, without a PIN and with nothing saved. Seeing the host's screen beside the player's may be part of it. Playing alone, below, needs much of the same.
- A Keycloak that serves other apps too (the user's choice, 2026-12-30; read in the code, and only the hostname is tried). The guide should say what this means, and `hosting/restore.sh` should be able to restore the realm `sunquizzed` alone:
  - Keycloak must run under `/auth` for all of its apps, as our nginx and backend have that path built in.
  - With `KC_HOSTNAME` (tried with 26.8.4), it must end in `/auth`, the realm `sunquizzed` needs its own Frontend URL, `<PUBLIC_URL>/auth`, and `TRUSTED_PROXY` must be set before anyone can log in. Without the Frontend URL, Keycloak refuses every login with "Invalid parameter: redirect_uri".
  - A restore replaces Keycloak's whole database, so it takes the users of the other apps back too.
  - A public address of Keycloak's own passes our gate for registration: its proxy should let through only the other apps' realms and `/auth/resources/`.
  - Our extension for the language counts in every realm.
- The first run of GitHub's checks (2026-12-30) failed in `images`: Compose there does not print what the hook of `settings-check` writes, only that it failed, so the test that looks for the names in the output of `up` fails. The refusal itself works, and the log has the names.
- Licenses and icon, before images are published:
  - `scripts/ci/image_licenses.py` passes a jar under the EPL if its header is written `EPL-2.0` in capitals or is missing, and an AGPL jar that also holds an MIT text. It does not look at the packages in the browser bundle.
  - `hosting/NOTICE` could name https://snapshot.debian.org, which keeps old versions of the packages. Whether pointing to others' servers for the source of the GPL parts is enough is not beyond doubt.
- From the final test of M10 (2026-12-30, passed on a stand-in for Unraid): at each start the log warns that SpringDoc's `/api/openapi` is enabled, though nginx answers 404 for it; and on a 320x568 phone, a question with a picture hides half of the second option until the player scrolls.
- In the host's lobby at 960x540 with 200 % text, a long quiz title gets no width, and the number of questions is cut (`styles.css`, the lobby's header). The PIN, QR code and buttons stay whole.
- From the final test of M9 (2026-12-30, passed), both small: when two people finish registering with one invite at the same moment, the one who is too late is told to open the link again, which then does not work, and is left as a user without an account; and on a 320 px phone a long email address on the administrator's page breaks inside a word.
- From the security review of M9 (2026-12-30), none needed before going online:
  - Refused logins as administrator each write a warning, so a flood of them can push older lines out of the log. Log only the first of each lock.
  - One unused invite can make several names in Keycloak, though only one gets an account; the administrator sees the others and can delete them.
  - A few addresses together can fill the 100 requests for invites; the administrator can remove them all at once (accepted in ADR 0025).
- From the final test of M7 (2026-12-30, passed):
  - After a restart in the middle of a question, the screens go back a step without saying why.
  - With ten running games, their buttons take 40 % of a phone's height on "Your quizzes".
  - Not reached by hand: the backend's own limit of 10 uploads at once, and the limit of 200 login pages.
- Backend memory crept 5-10 MB a run over 40 runs of four games with pictures, and answers in the last four runs took up to 420 ms instead of about 100. Run longer if a server with much traffic grows.

## A design studio for question types

**The user's vision for the end product** (2026-12-30, this description confirmed), to be split into milestones. What M6 built works, but is not this.

**The point:** the app has general parts, and the host designs the question. Kinds of questions, such as sorting into categories, are examples of what a host can make. They are never features for us to build one by one.

A host designs a question type in a studio:

1. **Areas:** the host adds as many as the question needs. They have no set role: no "question area" or "answer area". For example: one area with a title; one more with the question, an image or both; one more with the options true and false. Or a single area with a map, as on openguessr.com, where nobody needs a title or a question to see that they are to point out where they are.
2. **Building blocks,** added to any area from a toolbar or menu: text, images, video, sound, a map (OpenStreetMap). No YouTube links (user, 2026-12-30).
3. **What the player does:** click, drag or swipe, type, place a pin on a map.
4. **How it is scored:** the host says what is right: a click on a certain block, a block dragged to a certain place, a pin inside a country's border, a typed text that matches.

**A test of any design:** today's types (multiple choice, true or false, free text, pairs), sorting into categories and an openguessr question can all be made in the studio, by a host, with no code for any of them.

**What fits today** (ADR 0002, 0006): types are data, hosts run no code, and quizzes refer to types that never change. **What does not:** a type is a list of content, then one input, whose kind decides the scoring; options and pairs are parts of that input, and hold only text. The studio needs a model of its own: areas, blocks with ids, actions on blocks, and rules about them. That is an architecture decision, made and tried first.

**Milestones** (order agreed with the user, 2026-12-30; the first is M11, with "Try a quiz" above; the design and a prototype are shown to the user before building). The studio comes first, small but whole; each later one adds parts that work together with all the others:

1. **The studio** with areas, text and images, clicking, and the rule "these blocks are right". Preview for phone and big screen.
2. **Dragging** blocks to other blocks or areas, and typing, with their rules.
3. **Maps** and pins: see "Map answers".
4. **Sound and video,** and content that changes over time: see "Clue questions with falling points".

**To settle with the user:**

- Settled (2026-12-30): the host chooses the areas, their order and which stand side by side, and the app fits them to each screen.
- Settled (2026-12-30): the map comes with the app, unless that has a big downside. To find out first: the size of the map data at the detail that a question needs, and whether it can be an extra that a server downloads once.

## Cluster (was M8)

Taken out of the milestones by the user on 2026-12-30. "M8" in ADRs and comments means this: the app deploys to Rancher or OpenShift from code, and runs several backend replicas during a live game. Not decided: which cluster first. The lead's suggestion was plain Kubernetes manifests in a Helm chart that satisfies OpenShift's restrictions, tested on a local cluster.

From the review of the architecture (2026-12-29): a shared store cannot simply replace the one in memory (ADR 0003). Let each game live on one replica, which needs the PIN in the address of the WebSocket.

Running games are saved in PostgreSQL (ADR 0021): a row for each, which can name the replica that runs it.

Not planned: an OpenAPI file in the repository, written by a test that fails when it is outdated. Today an agent must start the backend to read it.

## Impressions from the first full games (2026-12-27)

From a tester. Ask the user after they have played.

- Phones never say who won, and "Join a new game" forgets the nickname.
- Long options are small on the host's screen at 1280x720.

## Admin page

**Asked for by the user** (2026-12-29). An administrator, whose user name and password are set by environment variables, manages the app in the browser:

- **Users:** delete, reset a password, and unlock an account that five wrong passwords have locked.
- **Saved data:** see it and clean it up. The user expects more to come up.

**What already fits:** Keycloak keeps the accounts, and the backend has a service account there that may manage users (ADR 0009). Deleting an account with its data exists for one's own. Today a forgotten password takes the README's `reset-password` command.

**Ideas from the lead, not decided:** space used per user, and deleting anyone's files, since a full server stops uploads for all; renaming or hiding question types without a maker, which nobody can do today (ADR 0018); running games; and closing registration.

**Decided by the user** (2026-12-29): the administrator can read other people's quizzes, and is a separate account that does not host or play.

**Planned in M9.** Decided by the user (2026-12-30): `/admin` may be reached from the internet. As assumed, without objection: per user, quizzes, files and space, where the administrator can delete a quiz or file; hiding any question type, and renaming those of hosts.

**Later, for invites:** sending the link by email from the app; and registered users who hand out invites to friends, also while registration is closed. How they get them is open: perhaps the administrator gives out a number (user, 2026-12-30).

**For the design:** no usable default password, so that without the variables there is no administrator. Lock after wrong passwords, as for others. The security review must cover it.

## Clue questions with falling points

Raised by the user on 2026-12-27.

A question has a topic and several clues, shown one at a time. A player locks in an answer when they think they know. Points depend on how many clues were shown, not on seconds: for example 10 after the first clue, then 8, 6, 4 and 2. The next clue comes after a set time, such as 15 seconds, or when the host decides.

**What already fits** (ADR 0006): a type holds an ordered list of 1-10 content blocks, so clues can be content blocks, later also images. The answer can be any input block.

**What is missing:**

- A question that opens in steps. The game would show content one part at a time, and send players only the clues shown so far.
- A scoring rule with points per step instead of the time bonus.
- Time per clue, and moving on by hand or automatically. Today a question has one time limit and one maximum.
- Possibly a number of clues that varies between questions. Today the type fixes the number of content blocks.

**To settle with the user:** is a wrong answer final, or may the player try again after the next clue?

## Map answers

Raised by the user on 2026-12-27.

The player answers by placing a pin on a map: as close as possible to a monument in a picture, or inside the country whose flag is shown.

**What fits:** an input block for the pin, and a scoring block for each rule:

- **Distance:** full points close to the target, falling to 0 at a distance the host sets.
- **Area:** correct if the pin is inside the country.
- **Closest wins:** players are ranked against each other.

**What is missing:** the map itself, on phones and in the host's editor; country outlines for the area rule; and a view of everyone's pins after the question. Pictures come in M5.

**To settle with the user:** absolute points by distance, or ranking between players? Should speed count too? Should the map come from an outside service or be bundled with the app? The first shows more detail, but is an outside dependency that sees players' network addresses.

## Quizzes to do on your own ("async")

Raised by the user on 2026-12-27.

A player does a quiz alone, whenever they like, and the score is registered. When someone else does the same quiz, the scoreboard is updated. Every question must be one that the app can judge, so none where the host decides. A quiz that has been played live can be done this way afterwards, if it meets that requirement.

**Decided** (2026-12-29): sound and video play on the player's own device by default, since there is no host's screen.

**What already fits:** judging and the time bonus know nothing about the live game (ADR 0007), and the server times answers. The player moves on instead of the host.

**What is missing:**

- Results that are saved. Live games are only in memory, and are gone afterwards.
- A scoreboard that belongs to one fixed version of the quiz, because a host can edit the quiz between two players.
- A way to tell whether a quiz qualifies. Each scoring block must say whether it needs the host, and whether it compares players: "closest wins" on a map would change earlier players' points.
- A way to share the quiz, such as a link, and for the host to open and close it.

**To settle with the user:**

- Do results from the live game and from playing alone share one scoreboard?
- May a player do the same quiz again, and which result counts? Without login, nothing stops a guest from trying again after seeing the answers.
- Does speed count, as in a live game?
- When does the player see the correct answers: after each question, or at the end?

## Support for screen readers

Not planned now (user, 2026-12-28), and not tested with a real screen reader. Help is welcome. What exists stays; clear labels, keyboard use and not relying on colour alone remain rules.

**Known gaps:** the start of the reading time and the moment the answers appear are not announced; and saving again in a quiz that is gone may be announced only as "Saving" (`quiz-editor.ts`, message `quiz-gone`).
