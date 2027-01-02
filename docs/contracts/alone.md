# Playing alone

ADR 0034. Not built yet: M14. Practice first, then sharing by a link. Every question is a design by then (ADR 0030). Designs, answers, `solution` and `result` are as in [studio](studio.md) and [live game](live-game.md).

## Practice

"Öva" beside an own quiz and a ready-made one. Needs login. **The server keeps nothing while someone practises**: the page asks for the questions, has each answer judged, and at the end sends all of them to have the best result kept.

No clock: the question's timing counts as `none`, there is no reading time, and speed gives nothing. Sound and video play on the own device.

**Which quiz** is `quizId=01a2...`, or `readyId=europe-countries&language=sv&smallIslands=false`, in the query of a `GET` and as fields in a body. Below it is `Q`.

```
GET  /api/practice?Q                              200 the quiz
GET  /api/practice/question?Q&version=7&number=3&step=2   200 one question, at a clue
POST /api/practice/check    {Q,"version":7,"number":3,"step":2,"answer":{"k1":["b3"]}}   200 how it went
POST /api/practice/check    {Q,"version":7,"number":3,"part":true,"answer":{"k1":{"SE":"NO"}}}   200 how those parts went
POST /api/practice/results  {Q,"version":7,"answers":[{"step":1,"answer":{...}},null]}   200 {"latest":{...},"best":{...},"better":true}
GET  /api/practice/best     200 {"best":[{"quizId":"01a2...","right":8,...},{"readyId":"europe-countries","smallIslands":true,...}]}
```

**The quiz:** `{"version":7,"title":"...","best":{...},"questions":[...],"pages":[...]}`; `best` is missing until there is one. Pages: [info pages](pages.md#alone). Each question is as in the live state while open, at step 1: `design` without anything `right`, `timing` `none`, `maxPoints`, `playback` `players`, and with clues `step` and `stepCount`.

**`check`** judges one answer and changes nothing: `{"design":...,"solution":...,"result":...}`, all as in the live state once closed. Without `answer` it is "Visa svaret", and all parts are missed. `step` is the clue shown, 1 if left out, and decides the points.

**A typed text that is not listed** has no host to rule on it, so whoever practises does. `check` then has, beside `design` and `solution`, `"unruled":["k1"]` in place of `result`. The page shows the text and what is right, asks "Räknas det som rätt?", and sends the same again with `"rulings":{"k1":true}`. An ask that needs no ruling is `unknown` there.

**`check` with `"part":true`** judges only the parts in `answer`, which is required: `{"solution":{"k1":{"SE":"SE"}},"shares":{"k1":{"SE":0}}}`, what is right in those and how right each is, and nothing of the others; no `design` and no `result`. An ask with one part has its `solution` and share by ask. Names are those of the open question; a chosen name is an id. A typed text that waits for a ruling is in `unruled` and has no share; `rulings` are only for asks in `answer`. Only `type`, `name`, `click` with `one` and `drag` to areas can be asked so, in a question with several parts; any other ask is `invalid` there, as its parts depend on each other or are moved about before they are done.

**`results`** takes one entry for each question, in their order, `null` for one without an answer, and judges them all again. A text without a ruling is wrong. A result is `{"right":41,"parts":47,"points":41,"maxPoints":47,"at":"..."}`: `right` is parts with a share above 0. **Best** is most points, then most right. One is kept for each account and quiz, for a ready-made one with and without small islands apart, in either language. A result for a newer version replaces the best of an older one.

**Marks that are places** have stand-ins while the question is open ([studio](studio.md#name)). `answer` of `check` and `results` is keyed by them, or by the ids. What `check` gives back is as once closed, by the ids. The page ties the two together by a mark's place among the `marks`, which is the same in both designs: to show what was filled in, and to fill in again what was right.

A body over 32 kB for `check`, or 1 MB for `results`, is `request_too_large`.

**Errors:** `quiz_not_found`, `quiz_not_playable`, `quiz_too_large` (an own quiz over the [sizes](authoring.md)), `validation_failed`, and `quiz_changed` if `version` is not the current one: the page then says so and begins again. The version of a ready-made quiz changes with its content, not its language.

Deleting the quiz or the account deletes the best results.

### On the page

`/quizzes/:quizId/practice` and `/practice/:readyId`. Where one is, and what is filled in, is kept in the browser, by user name and quiz, so a reload loses nothing; another device begins anew.

- One question at a time: choose or fill in, confirm with "Skicka svar" (ADR 0038), see what is right, "Nästa fråga". With clues, "Nästa ledtråd" shows the next, for fewer points.
- **Right or wrong at once** ("Visa rätt eller fel direkt"): a switch in a question with such parts, on from the start and remembered in the browser. A typed, named or dragged part is judged when it is filled in, a written field when it is left or on Enter, and is then marked, with what is right. A choice among answers is judged only with the button (ADR 0038). **Its first answer cannot be changed,** also with the switch turned off again; the page sees to that, as the server keeps nothing. The whole answer is still sent and judged at the end.
- **At the end:** right, points, the best, "Öva på det som blev fel" and "Öva på allt igen".
- **Only what was wrong or missed,** as often as wanted, until nothing is left: the questions that have such parts. **Inside a question, the parts that were right are filled in from the start and cannot be changed,** marked as done, so that of 47 countries only the missed ones are left to name. The whole answer is judged as always. A question with one part, `click` with `many`, and a scale in order, where the parts depend on each other, begin empty. Info pages are not shown.
- Such a round never counts for the best result; only one with all questions, begun empty.

## Sharing by a link

A host shares a quiz as it is now. Whoever has the link plays it alone, when it suits them, and lands on its scoreboard. **Here the server keeps the run,** as clues, clock and points must be the same for all.

```
POST   /api/shares              Q       201 a share; needs login, as the four below
GET    /api/shares              200 {"publicUrl":"https://...","shares":[...]}, own, newest first; publicUrl only if set
PATCH  /api/shares/{id}         {"open":false}   200 the share
DELETE /api/shares/{id}         204, with its runs
DELETE /api/shares/{id}/runs/{number}   204, off the scoreboard

GET    /api/shares/{id}/board   200, for anyone with the link
POST   /api/shares/{id}/runs    {"joinId":"5f0c...","nickname":"Åsa","asAccount":true}   201 {"token":"..."}
GET    /api/shares/{id}/run     200 the state         with Game-Token, as the three below
PUT    /api/shares/{id}/run/draft     as in the live game
POST   /api/shares/{id}/run/answers   as in the live game
POST   /api/shares/{id}/run/advance   {"state":"QUESTION_CLOSED","questionNumber":2}
```

- **A share:** `{"id":"...","title":"...","quizId":"01a2...","changed":true,"open":true,"createdAt":"...","runs":14,"finished":11}`. The link is `/q/{id}`, 122 random bits. It holds a copy of the quiz: `changed` says that the quiz is newer. To share the newer one makes another link with a scoreboard of its own.
- **Closed:** nobody new can start; whoever has started can finish, and the scoreboard is still shown.
- **The board:** `{"title":"...","questionCount":10,"open":true,"finished":11,"leaderboard":[{"rank":1,"number":4,"nickname":"Bo","points":1900}]}`, the 100 best that have finished. With a run's token also `me`.
- **A guest** gives a nickname, as in a live game, and is known only by the token in the browser. `asAccount` as there. Nicknames are unique in the share.
- **One run each:** an account, or a `joinId`, that has one gets a token to the same run. Guests can start again in another browser; nothing can prevent that.
- **The state** is that of a player in a live game, also on an [info page](pages.md#alone), without `LOBBY` and `LEADERBOARD`, `revision` and `playerCount`; the player advances. `me` has `rank` once finished. After each question its right answer is shown.
- **The clock** is the quiz's own timing, with reading, clues and points for speed. It is only times in the row: each request first brings the run to where it should be now, so an open question also closes for someone who has left, with the draft as the answer. The page asks again when its clock runs out. Between questions one may pause.
- **A draft** is as in [studio](studio.md#several-parts), in every question: one that is filled in but not sent counts at closing, timed as sent then, and `fromDraft` says so. For a run that was left, that is when the clock closed the question.
- **Plain fields:** what is not in `texts` is wrong. One without any `texts` cannot be judged: sharing is `quiz_not_shareable`, with a pointer to its place in the quiz, pages counted.
- **Kept of a run:** nickname, account, points, share and points per question, and the answer to the current question only. An unfinished run goes 30 days after it was last used.
- **Files** in a share are `media_in_use` until it is deleted.
- **Deleting an account** deletes its shares. Its runs in those of others keep place and points, without name.

**Limits:** 20 shares per account, `too_many_shares`. 1000 runs per share, `share_full`. From one address 30 starts an hour, `too_many_attempts`. Drafts at most every 5 s, three at once as when the page is left. Others: `share_not_found`, `share_closed`.
