# What has changed

What someone who runs the app should know, and what to do at an upgrade. The upgrade itself is [step 13](docs/going-online.md#13-upgrade), on Unraid [this](docs/examples/unraid.md#upgrade), and with Docker Compose [this](README.md#run-the-game).

## 1.12.0

At the upgrade, load pages of the app that are open anew: an old one shows nothing where there is an info page.

New:

- Info pages: a quiz can hold pages that stand between the questions, show something and ask nothing. Press “Add question” and choose “New section” or “Instructions” under “Info pages”. A page is moved, changed and deleted as a question, and questions are numbered without the pages.
- On a quiz’s page, “Info page” beside “Add question” adds a page last, and a button at each question adds one right before it. Where the time to answer or the minus points change, a line says “The rules change here.” and offers a page that says what is new; “No thanks” stops, in that browser, every suggestion in the quiz of a page that would say the same; a different change is still suggested.
- In a game, and when trying a quiz, an info page is shown large on the big screen and on the phones, and “Next” goes on. A sound or video on a page starts by itself on the big screen.
- In a shared quiz and in practice, a page is shown at its place, and the player goes on with “Next”. Practice of only what was wrong shows no pages.

Mended:

- In practice, two quick presses on “Next clue” take one clue, not two, which gave fewer points than were meant.

## 1.11.0

Nothing new to do at the upgrade.

New:

- Every answer is confirmed with the button “Send answer”, also pick one and true or false, which were sent by one press before. Until it is pressed, the choice can be changed. What is chosen but not sent still counts when the question closes, with the speed of that moment, and the player is told so. In practice with “Show right or wrong at once”, a choice among answers is judged with the button.
- On a quiz's page, the right pairs, and what is sorted where, are shown with their pictures and flags, and a flag with its country's name. Sound and video are named as such. Before, each said only that it was the question's picture.
- Once a question with flags is closed, each flag has its country's name: on the big screen, on phones, in practice, in a shared quiz and in the history, so that the host can read out which was which. Nothing says which country it is before that. The names are the map's, as in the studio, and with seven or eight pairs the big screen makes the flags smaller, so that all is in view. In the history on a phone, a question with flags to drag or sort now shows two places beside each other at most.

Mended:

- A name from a list that is typed in full, as “norway” for Norway, counts without a press on the suggestion, also when naming on a map. Before, it was no answer. Where only what is in the list counts, the button and the field say “Choose from the list”.
- After an answer that was not sent, the message no longer says that what was chosen counted, which was wrong for a change that never reached the server: the last choice that arrived counted.
- On a narrow phone, a word in a group of short answers is no longer broken over two lines when it lacks less than a pixel of room, as “Stockholm” could be.
- In practice's round of what was wrong, a choice that was already right no longer also says “Not sent”.
- A choice that was changed just before it was sent counts as changed also when the answer itself never reaches the server.

## 1.10.0

Nothing new to do at the upgrade.

New:

- A question can have several groups of answers to choose from, such as which country, which capital and which picture of a flag, each with its own right answer and points. In the studio, press “Add a group of answers”. Players see each group by itself, with its name and letters from A; short answers stand two by two on a phone where each word has room, and side by side on the big screen.
- A typed number that may be a year, a whole one from 1000 to 2100, now suggests no points from 10 off instead of about half of the number. Questions saved before are judged as before; change the distance in the studio to make one stricter.
- A flag is a block of its own in “Add”, beside text, picture and map: choose it and type the country’s name, in Swedish or English. Flags can be looked at, chosen among, dragged, placed on a scale and given as clues. Players are not told the country until the question is closed. Someone who cannot see hears only “Flag”.
- Six ready-made quizzes about flags, one for each continent: Africa, Asia, Europe, North America, South America and Oceania.
- Where a wrong or a missed part takes points away, players are told how many before they answer: on the phone, on the big screen, in practice, in a shared quiz and in the studio's preview.

Mended:

- A question with several named fields is shown with larger texts on the big screen, so that they can be read across a room. With a picture or a map in the same question the texts are as before.
- On the big screen, what closing writes on a picture answer stays inside its own card, also with four side by side.
- On the big screen, answers that are pictures or flags keep their size under two pictures or flags: those now stand side by side, also where one comes as a clue, and the question stays readable. Before, the answers shrank to slivers that lay under the pictures.

## 1.9.0

Nothing new to do at the upgrade.

New:

- The screen after joining welcomes the player by nickname.
- A scale can ask for years before and after Christ.
- The larger end of a scale of numbers may be written first, such as 5000 to 0.
- A new scale starts with one thing to place, whose text may be left empty.
- In a question with several things to get right, each answer can be worth its own points, or the points can be by how many are right, such as 1, 3 and 5.

Mended:

- The card of a question with a scale shows what is right.
- The history of a hosted game can be read on a phone also for a scale with long ends, and no longer says that nobody placed anything when players did.
- A press on a map where places are named, or countries and regions, selects what is under the finger. Before, a small country could be selected by a press far to the north or south of it, or in a neighbour beside it, and the name that was typed then counted against the small one.

## 1.8.0

Nothing new to do at the upgrade.

New:

- Typed answers are judged on the big screen by default: the list opens when the question closes. Judging on a phone is an option.
- A hosted game in the history shows how each question went: how many had it right, and what they chose.
- After the last question, a player's phone shows the three first, and the player's own place below if it is another.
- Practice can show right or wrong at once, for each part of a question. It is on from the start.
- Whoever made a question type can delete it, and the administrator anyone's. Questions made from it stay as they are.
- A host is told when a proxy stops the live connection, and the administrator's page can test it.

Mended:

- A user who is an administrator was at times asked to log in again by the administrator's page, or logged out.

## 1.7.0

Nothing new to do at the upgrade.

New:

- [Log in with Google](docs/going-online.md#log-in-with-google), off unless you set it up. Only then is there something of its own to do: a client at Google, two variables, and `keycloak-update`.
- The host can lock a game, so that nobody new joins.
- A question with clues can show one at a time: "Replace the one before".

## 1.6.0

**Make a backup first.** This version changes how every quiz and played game is stored, and the version before cannot read the database afterwards: the backup is the only way back. If the upgrade fails, the app does not start and nothing is changed.

- Games that are running are dropped: upgrade when nobody is playing.
- Every question is now of one kind, made in the studio. Older questions and results are converted.
- Pairs give points for each right pair, without a bonus for speed. The most that an old question of pairs gives is divided by its number of pairs.
- The answers "True" and "False" of older questions become the Swedish texts "Sant" and "Falskt", for every player.

New:

- Sound and video in any question, whole or in parts, also as clues for fewer points.
- Links to YouTube, if you run [MeTube](https://github.com/alexta69/metube) beside the app: set `METUBE_ADDRESS` and turn it on as administrator.
- Practise a quiz alone, and share one by a link that others play when they like, with a leaderboard of its own. Anyone with the link can play.
- Help beside hard choices, and a manual in the menu.

Limits for the size of what is sent:

- What is sent to the server has a largest size, well above what the app sends.
- Work on whole quizzes is done for a few requests at a time. When very many ask at once, the last are told that the server is busy.

## 1.5.1

Safer defaults:

- A new password may not be the user name or a very common one. Passwords that are set already stay.
- A login of Keycloak ends after 12 hours, as the app's does.
- Authenticator apps and security keys can no longer be added to an account.
- A role of your PostgreSQL that has nothing to do with the app can no longer connect to its databases.
- With Docker Compose, an `http` `PUBLIC_URL` that is not an address of this computer or a home network now needs passwords of your own too, as an `https` one does.

Limits for size and connections:

- A question has a largest size, 128 kB, and a quiz 2 MB, far above what quizzes usually need. A larger one that is stored already can be read, made smaller and deleted, but not played.
- The games that run at the same time have a largest size together.
- A player whose phone has not connected within 30 seconds gives the place back and can join again. One address can add 240 new players a minute, which a school class is well within.
- Invisible characters are taken out of nicknames.

Also:

- A video may now be 50 MB. **If you have a proxy in front of the app, raise its limit for a request to 60 MB** (nginx: `client_max_body_size 60m;`). Until then it refuses larger files than its limit.
- In the studio, what is dragged in the preview of the phone stays where it is dropped, and pairs and sorting are explained better.

**Docker Compose:** upgrade as usual.

**Without Compose, or on Unraid:** upgrade as usual, with its `keycloak-update` line. Then, once:

1. Close the databases to other roles. Use the name of your PostgreSQL container and, after `-U`, its administrator:

   ```sh
   docker exec postgres psql -U postgres -d postgres \
       -c 'REVOKE CONNECT ON DATABASE sunquizzed FROM PUBLIC' \
       -c 'REVOKE CONNECT ON DATABASE keycloak FROM PUBLIC'
   ```

   A [test version](docs/going-online.md#15-try-unfinished-work-beside-it) has a database of its own, `sunquizzed_test`: the same for it.

2. Keep the app's container from gaining rights. On Unraid, **Edit** `sunquizzed`, add `--security-opt no-new-privileges` to **Extra Parameters**, and **Apply**. Elsewhere:

   ```sh
   cd /srv/sunquizzed
   sed -i 's/docker run -d --name sunquizzed /&--security-opt no-new-privileges /' run-app.sh
   bash run-app.sh
   ```

3. If someone had added an authenticator app to an account, it is still asked for. Remove it in Keycloak's administration: the realm `sunquizzed`, **Users**, the user, **Credentials**.

## 1.5.0 and earlier

See the commits on GitHub.
