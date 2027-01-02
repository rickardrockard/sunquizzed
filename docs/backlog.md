# Backlog

Notes for planned milestones, and ideas that are not planned. The user decides when an idea moves to the roadmap.

## Notes for later milestones

- Links to YouTube: only the sound of an uploaded video cannot be chosen; and a fetch from YouTube itself, an iPhone and sound by ear were not tried by us.
- From going online (M9), not planned:
  - the upload speed at home: a 300 kB image to 200 players takes about 5 s at 100 Mbit/s and 24 s at 20 Mbit/s. A smaller copy for phones can be made from the stored image
  - worth a review of their own: attacks from very many addresses; keeping system packages in the images up to date; unusual sound and video files; privacy law, which matters if a school uses the app
- Media, if it is asked for: converting video on the server, and a smaller copy of images for phones where the uplink is slow.
- Two tabs that press Join at the same instant become two players (unlikely; the host can remove one).
- Two rules work but have no test: a held Enter does not confirm a removal (`player-list.ts`, `once`), and no message about a failed removal for a player who is gone after all (`host-game.ts`, `failure`).
- Cosmetic, from the check of M3: at 1280x720, two messages on a host's screen that has lost its connection hide part of the fifth row of the leaderboard; and a double-click on a cross just after the list of players opens selects a name as text.
- The bar before the answers is 93-97 % full, not quite full, when they appear, and moving it costs a slow phone more than needed (`timeline.ts`).
- A guest who logs in during a game does not get that game in their history, and nothing says so. The user accepted this for now on 2026-12-29.
- Logging in (all rare or small):
  - Registration tells when a name is taken, and a locked name is answered faster.
  - No test notices if the limit of 50 waiting requests or the call to `requests.failed` is removed.
  - A second tab can still be told that login failed if the first takes over 10 s, arrives over 3 s later, or 50 requests already wait.
  - Keycloak stays "healthy" if its extension for the language fails while in use; the login page then answers 500.
- From the final check of M4: the warning about a running game before an account is deleted shows only in the browser that hosts it; and the README's `reset-password` command does not mention `-p <name>` for a second copy.
- In a narrow host window (390x800, four options), the line about extra points makes the screen scroll about 35 px (`host-question.ts`).
- Free text (all small or rare):
  - With the judging list scrolled to its end, rows jump when "Connection lost" goes away (`judging-list.ts:84`): a press at that moment can rule on the row above. It shows, and can be changed.
  - A phone that misses states while another host screen rules can keep showing the old ruling (`judging-list.ts:282`).
  - With the keyboard up and the connection lost, the message covers the send button until the player scrolls (`player-answering.ts:100`).
  - A quiz may list both "Oslo" and "oslo", and players then see both. The editor could drop repeats.
  - A player who reconnects while a question is open can see from `revision` that something changed, but not what.
  - Not tried on a real phone with a real keyboard: ask the user when the milestone is shown.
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
- From the final test of M6 (2026-12-29): a type can be renamed to the name of a built-in one; fixed options that differ only in upper and lower case make a second type; and the question before an account is deleted does not say that its question types stay.
- Logs: the frontend's health check writes a line every 10 s (`access_log off` for it), each request that fails while the database is down logs a full stack trace, and nginx's error log holds the login code while the backend is down (not usable without the browser's cookie).
- Rare: after scrolling down in a wide window, zooming in, scrolling to the top and zooming out, the page jumps to the old place (`ui/shell.ts`).
- The limit of 20 characters in nicknames counts one family emoji as many.
- Restore: a port that is taken shows only after the data is restored, with a hint about Keycloak's password; and files uploaded while a backup runs come back without a row in the database, so nothing removes them.
- The first download is about 433 kB, and the build fails above 475. What a player does not need before the lobby goes in a lazy chunk.
- Saved games: `ResultSaver.stop` still logs that results "are lost"; and after a kill within half a second of a game's end, a ruling changed at the last question does not reach the history.
- Limits: count request bodies on all `/api` paths, not only uploads; and the README could advise a large group to register beforehand, as 60 can at the same moment from one address and then one a minute.
- One account can take all 10 places for uploads, so others cannot upload while it keeps at it. The rest of the app goes on.
- A tab refused with `too_many_connections` always needs a press; one try of its own when the phone wakes would spare it.
- From a review, both unlikely: the registration form stays blank until a reload if the connection is lost just as it asks whether one may register (`footer.ftl`, no `catch`); and on a very slow server, where the hook of `settings-check` starts more than 5 s after its container, a safe `docker compose up` stops with Docker's own error, and works when tried again.
- From writing the guide: `docker compose down` can give the app's network a new address, so that `TRUSTED_PROXY` is wrong and logging in fails until it is set again; a fixed subnet in `compose.yaml` would prevent it, but may collide with one that the server has. And SWAG's fail2ban can block a visitor who opens pages that need a login five times in 10 minutes, as the app answers 401; another answer to a guest would prevent it.
- With an https `PUBLIC_URL`, logging in also works on the plain port of the local network, where passwords cross unencrypted. The guide says not to use it.
- Choosing who proves a login, including Google. The user chose the first of these two (2026-12-30), after M11; the second stays an idea:
  - "Log in with Google" beside the password, through Keycloak: planned, M15, ADR 0035. Others that Keycloak knows, such as Microsoft or GitHub, can follow in the same way; each needs its own address let through in nginx.
  - Another issuer (OpenID Connect) instead of Keycloak, such as Authentik, Authelia or Google alone, so that Keycloak need not run. Larger: registration, invites, password reset, unlocking and deletion use Keycloak's own pages and interface.
- Easy to host (M10; decided by the user, 2026-12-30):
  - It is published for others to host, under the MIT license. The official guide says what the app needs of any reverse proxy and assumes no product; pages about one product are examples.
  - It runs from finished images without Docker Compose. An own PostgreSQL and Keycloak, named by environment variables, are the default. Compose stays as the quick way to get everything.
  - Still to do, after M11 (user, 2026-12-30): a Keycloak with an address of its own. See ADR 0026 and, for Google, 0035.
- `hosting/backup.sh` and `restore.sh` (all rare): neither compares `--postgres` with the app's `DB_HOST`, so a wrong name goes unnoticed if that server has the same databases; and a restore drops a database before its dump is restored, so that after a failure only the backup is left.
- From a review: with Compose, a restarted backend can give about 3 s of extra 502, on hosts whose DNS is slow to say no to unknown names (the one image is not affected); and if a later Keycloak leaves `bruteForceProtected` out of its answer, the log would wrongly say that the lock is off (`KeycloakDiagnosis.checkClient`).
- From M10-13, not tried: restoring only our realm with the project's own Keycloak image (`--optimized`) or a Keycloak on several networks, and mounting the two files into a Keycloak that has other apps.
- Licenses and icon, before images are published:
  - `scripts/ci/image_licenses.py` passes a jar under the EPL if its header is written `EPL-2.0` in capitals or is missing, and an AGPL jar that also holds an MIT text. It does not look at the packages in the browser bundle.
  - `hosting/NOTICE` could name https://snapshot.debian.org, which keeps old versions of the packages. Whether pointing to others' servers for the source of the GPL parts is enough is not beyond doubt.
- From the review of M10-13, on `restore.sh` beside other realms: after a failed import Keycloak stays stopped, and the message could say that it can be started by hand; after a power cut or `kill -9`, the temporary database, containers and folder stay, with password hashes; the client secret is for a moment a command's argument; the helper containers copy no `--add-host`, `--dns` or fixed address; and step 13 of the guide names the container `keycloak`, which a shared one may not be called.
- From the final test of M10 (2026-12-30, passed on a stand-in for Unraid): on a 320x568 phone, a question with a picture hides half of the second option until the player scrolls.
- In the host's lobby at 960x540 with 200 % text, a long quiz title gets no width, and the number of questions is cut (`styles.css`, the lobby's header). The PIN, QR code and buttons stay whole.
- From the final test of M9 (2026-12-30, passed), small: when two people finish registering with one invite at the same moment, the one who is too late is told to open the link again, which then does not work, and is left as a user without an account.
- From the security review of M9 (2026-12-30), none needed before going online:
  - One unused invite can make several names in Keycloak, though only one gets an account; the administrator sees the others and can delete them.
  - A few addresses together can fill the 100 requests for invites; the administrator can remove them all at once (accepted in ADR 0025).
- From the final test of M7 (2026-12-30, passed):
  - After a restart in the middle of a question, the screens go back a step without saying why.
  - With ten running games, their buttons take 40 % of a phone's height on "Your quizzes".
  - Not reached by hand: the backend's own limit of 10 uploads at once, and the limit of 200 login pages.
- Backend memory crept 5-10 MB a run over 40 runs of four games with pictures, and answers in the last four runs took up to 420 ms instead of about 100. Run longer if a server with much traffic grows.

- From the final test of M17 (2027-01-01), small:
  - With a map, a field and three pictures, the map is a low strip on the big screen, and the north of Norway is cut off.
  - Only typed fields are called by the host's words in the line of points: a choice is "Valet".
  - Phones write "Fält 1" at a field that has the host's word above it.
  - Two own types can get the same name, such as "Text, skala, 1 svar".
  - After "efter antal rätt" with 1, 3, 5, "olika för varje svar" begins with 5 for each.
  - "Lyssna och svara" says "Frågan är klar." before a sound is uploaded.
  - A year in a number field is written "1 974".
  - Before anyone answers, the big screen shows "Ditt svar" above the middle of a scale, as if it were a guess.
  - At 360x640, the last end of an open scale is below the send button until the player scrolls.
  - Typing "Nor" in a list of countries offers four others before Norge, by alphabet.
  - With all rows of a suggested scale empty and "efter antal rätt" chosen, writing the first row hides the points until the second is written. Nothing is lost.
  - Points by number right for 20 parts take five lines on a big screen of 1280x720, and the map gets lower.
  - `KeycloakDiagnosisTest.noAnswer` failed once, as the lookup of a name took too long.
- From M17-09 (2027-01-01), about presses on a map (`frontend/src/app/map/press.ts`):
  - Inside a narrow country, the circle of a small neighbour can take the press, on phones and computers: Croatia gives Slovenia, Switzerland gives Liechtenstein. A smaller circle would make Rwanda and Burundi harder to press. On the map of the world, Romania may need zooming.
  - The same circle takes presses in southern Senegal (Gambia) and near Rome (Vatican City). The chosen one is shown before a name is typed.
  - On a phone, the ring of Seychelles lies mostly under "Visa allt" until one zooms.
  - Of two places almost on the same spot, such as Wien and Bratislava, a second press opens the one already named, and typing replaces its name.
  - The unit tests catch a mirrored position, but not one 15 pixels too low.
  - In `e2e/tests/practice.spec.ts` the pattern `^(Correct|Wrong answer)$` never matches "Correct answer".
- From the review of M17-01 (2027-01-01), about scales:
  - At 320 px, three things with long names and years touch each other once closed (`gap` in `scale/scale-line.ts`).

## M18: flags, and several choices

Approved by the user on 2027-01-01, all five, for the version after 1.9.0. Built 2027-01-02.

1. **Flags of all countries.** The flags of the map's 197 countries come with the app.
   - **A flag is a building block of its own** in the studio, as text, picture and map are (the user, 2027-01-02). It is found by the country's name, in any question: to look at, click on, drag or place. No upload, and no space used.
   - The address of a flag never tells its country, as `SE.svg` would.
   - Ready-made quizzes "Flags of Europe" and so on, one for each continent: a flag and four countries to choose from.
   - Source: ADR 0037.
2. **Several groups of answers to choose from in one question.** Today the studio makes one group of all answers to click on. "Which country, which capital, which flag", each with its own options, shall be possible.
3. **Players are told of minus points before they answer.**
4. **A stricter default for typed years.** A year as "ett tal" gives points up to 1000 years off unless the host changes it: for 1974, 1975 gave 299 of 300, and 1500 would give about 158. Questions already made keep what they have.
5. **Larger texts on the big screen** for questions with several fields: about 20 px at 1080p today, smaller than the line of points.

**From the reviews of M18** (2027-01-02), small, not planned:

- On the big screen, several fields under a picture or beside a map still have texts of 26 px at 1080p. Larger ones need another layout, as fields side by side.
- All accepted spellings are shown on the big screen once closed, and long lists make the texts small. Showing the first few would help.
- With clues and several fields, the texts change a step as a clue comes. A right answer that wraps puts its tick on a line of its own.
- In a practice round of only what was wrong, the points of each answer are listed, though the round gives none.
- **Several groups.** Points, and "one or several", can still follow the wrong group in the studio when a joined group is left by joining a third, when the area it joined is removed, or when a stored column joins another group and is split again. What is right never moves, and the points list shows it.
- Four groups of long answers fit the big screen at 1280x720, but in small text. A group's name in the same area as its answers stands nearer the group above; the studio gives it an area of its own.
- On a small phone, "Correct answer" touches the last line of a right answer of two lines that was not chosen.
- A question that names one single mark on a map, with a minus, made through the API, shows the minus only while it is read (`worth.ts`).
- Two changes to an answer within one frame keep only the last. Only a script managed it.
- **Flags.** If the list cannot be fetched, each flag block needs its own "Try again". Sorting into a flag, the studio says "belongs to: row 2", not which flag. A screen reader hears a place as "Flag" but its button as "Put in Flag 4", and once closed the browser's name for a country, which may differ from the map's ("Côte d'Ivoire"). After a suggestion is chosen with Enter, focus is on nothing until the next Tab.
- The map on a phone is built again when a question closes, which can be seen as a brief redraw.
- On the big screen, pairs with a picture or flag to look at in the same question: the names of the places cover part of what is to be dragged. Seen in the studio's preview.
- The quiz's page says "Frågans bild → Danmark" for flags and pictures to pair, so a host cannot check the pairs without opening the question. Mended in 1.11.0.
- In the studio at 1024 wide, long places beside the flags break inside words.
- **From the trial of M18:** once closed, the big screen does not name the flags, so a host cannot read out which was which (mended in 1.11.0). Flags on a closed scale are tiny at 720p. Years are written "1 974". "Dela som frågetyp" turns itself on with a new layout, so most new questions leave a type behind. The quiz's page says "300 poäng" for a question of three parts at 300 each. The suggested points fall from 1000 to 500 to 300 for each right as groups are added, without a word.

**From M19** (2027-01-02), small, not planned:

- A change made in the last second before the host ends a question is lost, and the choice before it counts (drafts go out once a second).
- "Not sent" is shown only on choices. What is typed, placed or dragged says it only through the button.
- With clues, a choice made at the first clue and never sent gets the points of the last, and the message does not say so.
- When the host ends a question early, a player without an answer reads "Tiden tog slut".
- A number that cannot be read, such as "abc9e99", gets only an orange border.
- The quiz's page names flags in pairs and sorting, not among choices or on scales; for an administrator it names none, as `/api/flags` needs a user's login.
- A page left open over an upgrade can lose what is filled in and not sent, as its later files are gone. A reload mends it. The app could say that there is a new version.
- CI does not check the formatting of `e2e/`.
- In practice with right or wrong told at once, on a phone: a name typed in full for one mark is dropped if the map is tapped where it selects another; and putting the keyboard away with "niger" typed may judge Niger though the player was on the way to Nigeria (`namer.ts`, `suggest-field.ts`).
- What is typed in the first second after a question appears did not count in one scripted run. Not explained.
- `studio-flags.spec.ts` leaves the script with all countries' names out of its check; it could still look there for the files of the flags shown.

## A design studio for question types

**The user's vision for the end product** (2026-12-30, this description confirmed), to be split into milestones. What M6 built works, but is not this.

**The point:** the app has general parts, and the host designs the question. Kinds of questions, such as sorting into categories, are examples of what a host can make. They are never features for us to build one by one.

A host designs a question type in a studio:

1. **Areas:** the host adds as many as the question needs. They have no set role: no "question area" or "answer area". For example: one area with a title; one more with the question, an image or both; one more with the options true and false. Or a single area with a map, as on openguessr.com, where nobody needs a title or a question to see that they are to point out where they are.
2. **Building blocks,** added to any area from a toolbar or menu: text, images, video, sound, a map (OpenStreetMap).
3. **What the player does:** click, drag or swipe, type, place a pin on a map.
4. **How it is scored:** the host says what is right: a click on a certain block, a block dragged to a certain place, a pin inside a country's border, a typed text that matches.

**A test of any design:** today's types (multiple choice, true or false, free text, pairs), sorting into categories and an openguessr question can all be made in the studio, by a host, with no code for any of them.

Built: M11 to M13.

## Cluster (was M8)

Taken out of the milestones by the user on 2026-12-30. "M8" in ADRs and comments means this: the app deploys to Rancher or OpenShift from code, and runs several backend replicas during a live game. Not decided: which cluster first. The lead's suggestion was plain Kubernetes manifests in a Helm chart that satisfies OpenShift's restrictions, tested on a local cluster.

From the review of the architecture (2026-12-29): a shared store cannot simply replace the one in memory (ADR 0003). Let each game live on one replica, which needs the PIN in the address of the WebSocket.

Running games are saved in PostgreSQL (ADR 0021): a row for each, which can name the replica that runs it.

Not planned: an OpenAPI file in the repository, written by a test that fails when it is outdated. Today an agent must start the backend to read it.

## Impressions from the first full games (2026-12-27)

From a tester. Ask the user after they have played.

- Long options are small on the host's screen at 1280x720.
- Practice on a phone, 360 wide: the second line of a long wrong answer under "Fel:" is cut off ("Sveriges län").
- The browser test "a whole room registers at once" failed once in CI (2026-12-31), as a slow machine gave no database connection in time. If it comes back, find out whether the app should wait longer.

## Info pages between questions

The user, 2027-01-02:

> An "question" without a question, that can serve as an info page between questions. It could mark the beginning of a section/category, but it could also be used to give instructions about the coming question(s). If a question is added which options differ from the defaults set for the quiz, the game could ask/suggest that such a page is added.

**Decided by the user** (2027-01-02), and built as M20, in 1.12.0:

- A page made in the studio of the same blocks, without answers, points or clock. On the big screen and on phones; the host goes on with a button. No leaderboard after it, and it is not counted in "Question 3 of 10" or in the results.
- In a shared quiz and in practice, the player goes on with a button, and no time runs.
- Two starts in the studio: a new section, and instructions.
- The suggestion is a line on the quiz's page, not a question that stops the host: where the rules change from the question before (timing, minus points), a button adds a page with the text written. Once for a run of questions alike, and it can be dismissed.

**From M20** (2027-01-02), not planned. The first three matter most:

- A shared quiz with a closing page, such as "Tack för ikväll!": who closes the tab there never comes on the board, though every question is answered. A run is finished by "Se resultatet", as before pages, but such a page invites leaving. The server could finish the run when the last question closes.
- Practice shows pages about speed and time, though it has neither.
- "Reglerna ändras här." does not say what changes before the page is added.
- Practice, if saving fails (`practice-page`): after "Öva på allt igen", the points of the round before, and "A new best!", stand as those of this one until it is saved. "Öva på det som blev fel" after a failed save drops the full round's result.
- On phones the button at each question says only "Info". At 320 wide with text at 200 %, the two buttons at the bottom are only icons.
- After minus for wrong and missed answers, a page for minus on wrong ones only does not say that missed ones cost nothing now.
- "Nej tack" on the last line, scrolled to the end of a short quiz: "Ta bort" or "Ändra" of the question above comes under the edge of where the button was.
- After a question, a phone says "Nästa fråga kommer när värden går vidare", also when a page comes after the leaderboard.
- The big screen with text at 200 % at 1280x720: a picture under a title needs a scroll (`host-info.ts`).
- Not tried: real phones, Safari, Firefox, a screen reader, the sound heard, video on a page.
- **CI:** `images-parts (1/2)` takes 7-8 of its 10 minutes, and was stopped once by a slow machine with all tests passed. Split it further.

## Admin page

Sending an invite link by email from the app.

## Larger maps

Wanted only if someone asks. Up to zoom 6, a map with streets left out but roads, water and names from [Protomaps](https://docs.protomaps.com/basemaps/downloads) (OpenStreetMap) is 45 MB; zoom 8 is 567 MB and zoom 10 3.9 GB (measured 2026-12-30). It needs [MapLibre](https://maplibre.org/), 415 kB, and the text "© OpenStreetMap". Street views as on openguessr.com are another service's pictures; the host uses own photos.

**Closest wins,** where players are ranked against each other on a map, was thought of but not asked for.

## Map quizzes that come with the app, and questions with several parts

The user, 2026-12-30:

> A nice extra feature could be predefined map quizzes that you can play as they are, or include as part of your own quiz. Like the one I suggested, name each country in Europe/Asia/Africa. With options to not include small island countries.

> I agree with your suggestions for questions with several parts, except it should also be settable if wrong answers (picking the wrong name of a country) and missed answers (you didn't select one of the countries in Europe at all) should cost points.

**Decided by the user:** a question never gives less than 0 points. No speed bonus with several parts, and what is filled in is sent when time runs out. Countries on more than one continent are listed with a switch each where the host chooses a continent, and nothing is fixed in the app; Russia and Turkey are on from the start in both Europe and Asia.

**In the prototype** (`docs/examples/studio/prototype.html`): Cyprus starts on in Europe only; Kazakhstan, Georgia, Azerbaijan and Armenia in Asia only; Egypt in Africa only; Indonesia in Asia only. "Small island country" is one without a land border and under 6,000 km². Countries are the members of the UN, Vatican City, Kosovo, Palestine and Taiwan.

## Play on your own

Built (M14): ADR 0034 and `docs/contracts/alone.md`. **Not planned:** choosing when a share closes by itself; shared runs in the history; practice for guests.

## Support for screen readers

Not planned now (user, 2026-12-28), and not tested with a real screen reader. Help is welcome. What exists stays; clear labels, keyboard use and not relying on colour alone remain rules.

**Known gaps:** the start of the reading time and the moment the answers appear are not announced; and saving again in a quiz that is gone may be announced only as "Saving" (`quiz-editor.ts`, message `quiz-gone`).

## Two pictures above answers in words

On the big screen, two pictures in one area can leave too little room for answers in words: with six of them at 1366x625, or with three groups of them, the question's text is 12-20 px and things overlap. With picture answers this is mended (M18-11) by standing the pictures side by side.
