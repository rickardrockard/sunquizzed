# Backlog

Notes for planned milestones, and ideas that are not planned. The user decides when an idea moves to the roadmap.

## Notes for later milestones

- From the review of M10-15 (rare): two requests for an invite at the moment their account is deleted could deadlock; PostgreSQL ends one, and it can be sent again (`Invites.createOwn`).
- From going online (M9), not planned:
  - the upload speed at home: a 300 kB image to 200 players takes about 5 s at 100 Mbit/s and 24 s at 20 Mbit/s. A smaller copy for phones can be made from the stored image
  - worth a review of their own: attacks from very many addresses; keeping system packages in the images up to date; unusual sound and video files; privacy law, which matters if a school uses the app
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
- The first download is about 433 kB, and the build fails above 475. What a player does not need before the lobby goes in a lazy chunk.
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
  - Still to do, after M11 (user, 2026-12-30): login with Google, and a Keycloak with an address of its own. See ADR 0026.
- `hosting/backup.sh` and `restore.sh` (all rare): neither compares `--postgres` with the app's `DB_HOST`, so a wrong name goes unnoticed if that server has the same databases; a nightly backup that runs during a restore can save a half restored database as a good one; and a restore drops a database before its dump is restored, so that after a failure only the backup is left.
- From a review: with Compose, a restarted backend can give about 3 s of extra 502, on hosts whose DNS is slow to say no to unknown names (the one image is not affected); and if a later Keycloak leaves `bruteForceProtected` out of its answer, the log would wrongly say that the lock is off (`KeycloakDiagnosis.checkClient`).
- From M10-13, not tried: restoring only our realm with the project's own Keycloak image (`--optimized`) or a Keycloak on several networks, and mounting the two files into a Keycloak that has other apps.
- Licenses and icon, before images are published:
  - `scripts/ci/image_licenses.py` passes a jar under the EPL if its header is written `EPL-2.0` in capitals or is missing, and an AGPL jar that also holds an MIT text. It does not look at the packages in the browser bundle.
  - `hosting/NOTICE` could name https://snapshot.debian.org, which keeps old versions of the packages. Whether pointing to others' servers for the source of the GPL parts is enough is not beyond doubt.
- From the review of M10-13, on `restore.sh` beside other realms: after a failed import Keycloak stays stopped, and the message could say that it can be started by hand; after a power cut or `kill -9`, the temporary database, containers and folder stay, with password hashes; the client secret is for a moment a command's argument; the helper containers copy no `--add-host`, `--dns` or fixed address; and step 13 of the guide names the container `keycloak`, which a shared one may not be called.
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

- From the review of M11-04, all rare: a list of types that failed to load while a saved question opened goes unsaid, and sharing may then show a type that the administrator hid (`studio-page.ts`); an old choice question switched to another type cannot be switched back without discarding (`quiz-editor.ts`, `selectable`); an "Other type" chosen for a quiz that then failed to load opens in the next quiz visited (`new-question.ts`); a faulty time is sent, hidden, if the quiz has no time limit. A question at the limits of length is too small to read on the big screen: the studio could warn.

## A design studio for question types

**The user's vision for the end product** (2026-12-30, this description confirmed), to be split into milestones. What M6 built works, but is not this.

**The point:** the app has general parts, and the host designs the question. Kinds of questions, such as sorting into categories, are examples of what a host can make. They are never features for us to build one by one.

A host designs a question type in a studio:

1. **Areas:** the host adds as many as the question needs. They have no set role: no "question area" or "answer area". For example: one area with a title; one more with the question, an image or both; one more with the options true and false. Or a single area with a map, as on openguessr.com, where nobody needs a title or a question to see that they are to point out where they are.
2. **Building blocks,** added to any area from a toolbar or menu: text, images, video, sound, a map (OpenStreetMap).
3. **What the player does:** click, drag or swipe, type, place a pin on a map.
4. **How it is scored:** the host says what is right: a click on a certain block, a block dragged to a certain place, a pin inside a country's border, a typed text that matches.

**A test of any design:** today's types (multiple choice, true or false, free text, pairs), sorting into categories and an openguessr question can all be made in the studio, by a host, with no code for any of them.

**What fits today** (ADR 0002, 0006): types are data, hosts run no code, and quizzes refer to types that never change. **What does not:** a type is a list of content, then one input, whose kind decides the scoring; options and pairs are parts of that input, and hold only text. The studio needs a model of its own: areas, blocks with ids, actions on blocks, and rules about them. That is an architecture decision, made and tried first.

**Milestones** (order agreed with the user, 2026-12-30; the first is M11, with "Try a quiz" above; the design and a prototype are shown to the user before building). The studio comes first, small but whole; each later one adds parts that work together with all the others:

1. **The studio** with areas, text and images, clicking, and the rule "these blocks are right". Preview for phone and big screen.
2. **Dragging** blocks to other blocks or areas, and typing, with their rules. From here on, building blocks are chosen in one menu instead of a button each (user, 2026-12-30). **2 and 3 are M12.**
3. **Maps** and pins.
4. **Sound and video,** and content that changes over time.

**To settle with the user:**

- Settled (2026-12-30): the host chooses the areas, their order and which stand side by side, and the app fits them to each screen.
- Settled (2026-12-30): work goes on while a version waits to be tried. Test images are published from branches, never as `latest`, so that the user chooses when to take one.
- Settled (2026-12-30): the map comes with the app, unless that has a big downside.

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

Sending an invite link by email from the app.

## One kind of question (M13, next)

Designed: ADR 0030, 0032 and 0033, `docs/contracts/links.md`, and "Sound and video" in `docs/contracts/studio.md`. The user, 2026-12-30: MeTube in one step with sound and video, not after it; everyone with an account may use it once the administrator turns it on; `METUBE_ADDRESS` is already set in the user's container, do not rename it; a question can play several parts of a file, also as clues, "last play the chorus for the least amount of points". This replaces "No YouTube links". Left out: only the sound of an uploaded video.

**The limit for a video becomes 50 MB,** as the usual value (user, 2026-12-30; it was 15). What follows:

- **Proxies in front** must take 60 MB. Everyone who upgrades has to change theirs, and the release notes say so. Until then such a proxy refuses files over 20 MB.
- **Space stays** at 10 GB per account, now 200 of the largest videos instead of 680, and 100 GB in all. Lower it with `MEDIA_USER_GB` on a small disk. Backups grow with the files.
- **The checks** need no more memory or time: the file is copied in pieces of 64 kB, and of a video only its lists are read (seen in the code, not measured).
- **nginx** stores what is being uploaded in `/tmp` of its container before the login is checked: at 20 at once per address, 1 GB instead of 300 MB. The app's free gigabyte is measured in the media folder, not there.
- **On the big screen,** the usual, one device plays 2.5 Mbit/s in 720p.
- **On phones,** 20 players take 50 Mbit/s together in 720p, and up to 1 GB for one video; an uplink of 20 Mbit/s carries about 8, and answers wait behind. Each phone may use 50 MB of its mobile data. So phones still fetch nothing before a press, and the studio says what it costs. A sound is 135 kbit/s: 3 Mbit/s for 20.

**The conversion.** The user has nothing to keep, but others may. The least that is safe is all of ADR 0030, as each short cut costs as much or loses someone's work:

- Leaving out the history saves only the answers of three inputs, and the history page would need games without questions.
- One Flyway migration in Java, as `design_key` is made by code, with its own frozen copy of what it reads. In one transaction: if anything in it fails, the app does not start, nothing is changed, and the version before still works.
- It changes the shape and checks nothing else: a missing file, or a text over a later limit, must not stop it.
- `saved_game` is emptied, and the old built-in types are removed.
- Ids of blocks are new and random, as players see them, and the order of a drag says what is right.
- `accepted` may be empty, so a plain field's `texts` takes 0-20.
- A host's type that becomes equal to one that exists is dropped, as `design_key` is unique; the log names it.
- The release notes say first: make a backup, as the version before cannot read the database afterwards.

## Help in the app, and a manual

The user, 2026-12-30: a help button with a dialog where something is described in more detail, and a manual beside the language button, best made when the product is nearly finished, "to not risk having dated texts scattered around"; "maybe that manual just brings in all the help texts from the help dialogs".

Proposed: each help text is written once, in Swedish and English, by the choice it explains. A small question mark there opens it, and the manual shows them all by subject, so they cannot differ. A test finds a text that the manual lacks, or that nothing opens. No cursor with a question mark: a phone has none.

## Larger maps

Wanted only if someone asks. Up to zoom 6, a map with streets left out but roads, water and names from [Protomaps](https://docs.protomaps.com/basemaps/downloads) (OpenStreetMap) is 45 MB; zoom 8 is 567 MB and zoom 10 3.9 GB (measured 2026-12-30). It needs [MapLibre](https://maplibre.org/), 415 kB, and the text "© OpenStreetMap". Street views as on openguessr.com are another service's pictures; the host uses own photos.

**Closest wins,** where players are ranked against each other on a map, was thought of but not asked for.

## Screens still to be tasks

For M12, when task files are free. Each is one task for `frontend`, game and studio together, after M12-11 and M12-12, and ends in a test image. They can be built at the same time once the first two have merged, as each has files of its own. All follow the prototype, `docs/contracts/studio.md` and the rules in M12-11: finger, keyboard, dark mode, drafts, no growth of the first download.


## Map quizzes that come with the app, and questions with several parts

The user, 2026-12-30:

> A nice extra feature could be predefined map quizzes that you can play as they are, or include as part of your own quiz. Like the one I suggested, name each country in Europe/Asia/Africa. With options to not include small island countries.

> I agree with your suggestions for questions with several parts, except it should also be settable if wrong answers (picking the wrong name of a country) and missed answers (you didn't select one of the countries in Europe at all) should cost points.

**Decided by the user:** a question never gives less than 0 points. No speed bonus with several parts, and what is filled in is sent when time runs out. Countries on more than one continent are listed with a switch each where the host chooses a continent, and nothing is fixed in the app; Russia and Turkey are on from the start in both Europe and Asia.

**In the prototype** (`docs/examples/studio/prototype.html`): Cyprus starts on in Europe only; Kazakhstan, Georgia, Azerbaijan and Armenia in Asia only; Egypt in Africa only; Indonesia in Asia only. "Small island country" is one without a land border and under 6,000 km². Countries are the members of the UN, Vatican City, Kosovo, Palestine and Taiwan.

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

**The user, 2026-12-30:** "They would work great with the pre-made quizzes, you can practice your geography skills by naming countries."

**Decided** (user, 2026-12-30): M14, straight after M13, in two steps:

1. **Practice:** "Öva" beside a ready-made quiz and an own one. Alone, without a PIN or a big screen, the right answers after each question, as often as one likes, with the own best result, and again with only what was wrong or missed.
2. **Share by a link,** with a scoreboard, as described above.

**To settle with the user:**

- Do results from the live game and from playing alone share one scoreboard?
- May a player do the same quiz again, and which result counts? Without login, nothing stops a guest from trying again after seeing the answers.
- Does speed count, as in a live game?
- When does the player see the correct answers: after each question, or at the end?

## Support for screen readers

Not planned now (user, 2026-12-28), and not tested with a real screen reader. Help is welcome. What exists stays; clear labels, keyboard use and not relying on colour alone remain rules.

**Known gaps:** the start of the reading time and the moment the answers appear are not announced; and saving again in a quiz that is gone may be announced only as "Saving" (`quiz-editor.ts`, message `quiz-gone`).
