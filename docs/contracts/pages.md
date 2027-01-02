# Info pages

ADR 0039. M20, not built yet. A page between questions shows something and asks nothing: it opens a section, or explains what comes. This file holds all that is special about pages; the rest is as in [studio](studio.md), [authoring](authoring.md), [live game](live-game.md) and [playing alone](alone.md).

**In the app** it is "Infosida" / "Info page".

## In a quiz

A page stands among the `questions` of a quiz. It is an entry whose design has an empty `asks`:

```json
{"id":"01a3...","design":{"rows":[[{"id":"a1","blocks":[{"id":"b1","block":"text","text":"Part 2: Capitals"}]}]],"asks":[]}}
```

- **All that questions have by their `id`** works for pages: add, `PUT`, `DELETE`, `question-order`, the quiz's `version`, files in use, sizes. A `PUT` may turn one into the other.
- **Without** `timing`, `timeLimitSeconds`, `readingTimeSeconds` and `maxPoints`: ignored in a request, missing in an answer. The server stores null and 0, which a change of the quiz's timing leaves alone.
- **Limits:** a quiz has at most 100 questions and pages together.
- **Blocks:** text, picture, flag, sound, video and map, with the limits of a question. `invalid`, where they stand: `field` and `scale`, `minus`, `pointsByCount`, `stepPoints`, `replaceClues`, `layerSteps`, `stays`, and a `step` of a block or part.
- **A type** is never a page: there an empty `asks` is `too_few`, as before.
- **`questionCount`** in the list of quizzes counts questions only. Without any, a quiz cannot be played, tried, shared or practised: `quiz_not_playable`, however many pages it has.

**Adding before a question:** `POST /api/quizzes/{id}/questions?version=7&before=01a3...` puts the new entry, question or page, before that one. Without `before` it comes last. One that is not in the quiz is `question_not_found`, and nothing is added.

## Left out of the questions

What is played is a copy of the quiz, and the copy takes the pages apart: `questions` holds questions only, and `pages` holds `{"after":0,"design":{...}}`, in order, where `after` is how many questions come before. **So every number elsewhere is about questions only:** `questionNumber`, `questionCount`, `number`, `answers` in practice, rulings, points, the scoreboard, results and history. What does not know of pages leaves them out.

The history stores no pages and shows none.

One number counts both: the pointer `/questions/3` of `quiz_not_shareable` is a place in the quiz as the host has it.

## Live

A new state, `PAGE`:

```json
{"revision":42,"role":"player","state":"PAGE","questionNumber":2,"questionCount":10,
 "page":{"number":1,"count":2,"playback":"host","design":{...}},"nextPage":true, ...}
```

- **`questionNumber`** is the latest question's, 0 before the first. `page.number`, from 1, and `page.count` are among the pages that stand together there.
- **Missing:** `question`, `solution`, `playing`, `answer`, `draft`, `fromDraft`, `result`, `answers` and `leaderboard`. The rest is as in other states.
- **`nextPage`:** `true` in any state, for all, when the step that `advance` takes from it is a page; otherwise missing. Buttons use it: after the last question "Show the final result" would else be wrong.
- **`page.design`** is shown as an open question's: a flag's country and the names of marks are left out, as the next question may ask for them, and a phone gets no `file` of a sound in `parts` with `playback` `host`. The host writes the names that are to be seen.

**Steps.** Pages stand before the question they are before, after the leaderboard:

```
LOBBY → PAGE… → QUESTION_READING → QUESTION_OPEN → QUESTION_CLOSED → LEADERBOARD → PAGE… → QUESTION_READING
the last question:                                 QUESTION_CLOSED → PAGE… → FINISHED
```

- **Only the host goes on:** `{"state":"PAGE","questionNumber":2,"page":1}`. Without `page` it is `required`; another than the one shown is `game_moved_on`, so that a press that arrives twice takes one step.
- **No clock,** no closing, no leaderboard after it. The next question's reading begins when the host goes on.
- **Answers, drafts and rulings** are refused as between questions: `question_closed`, `game_moved_on`. The same answer again is still 204; another one to the latest question is `question_closed` too, not `already_answered`. Rulings on a question thus end when its page comes, as with the next question.
- **Joining or reloading** during a page shows that page. Who joins is in from the next question; nothing says "late", as no question is missed.
- **A restart** keeps a page that is shown. A question that was read or open is asked again from the step before it, which is its last page if it has any.
- **Saved games** from before have no pages, and go on.

**On the big screen:** the design, as large as it fits; the button "Nästa" / "Next", or to the final result; the steps without "Question 2 of 10"; how to join, as in a question. Sound and video as in a question while open: with `host` the first starts by itself, but not after a reload.

**On a phone:** the same design, and that the host goes on. A phone shows the page also to one who was late for the question before.

**Trying a quiz** is the same game. **Judging on a phone** says that there is nothing to judge.

## Alone

- **A shared quiz:** the state is as above, for the player, who advances it in the same way with "Nästa". No time runs on a page, and the clock of the next question starts at the press. Answers and drafts on a page are `question_closed`, but the same answer again is 204. A run is finished, and on the board, once the last page is passed. The share holds the pages of its copy; `questionCount` on the board is without them. Shares and runs from before have none, and go on.
- **Practice:** `GET /api/practice` has `"pages":[{"after":0,"design":{...}}]` beside `questions`, empty if there are none. The page shows them at their places, those after the last question before the result, and remembers in the browser which has been passed. The result is sent when the last question is passed, also with pages after it, and once: a page waits for no answer and says nothing if it fails, and the result then sends it again. `check` and `results` know nothing of pages.
- **The round of what was wrong** shows no pages. "Öva på allt igen" does.

## In the studio

"Infosidor" / "Info pages" is a group of its own among what to begin from, for both kinds of page. These are in the frontend only:

| Start | Holds |
|---|---|
| "Nytt avsnitt" / "New section" | an empty text, for the section's name, and below it an empty picture |
| "Instruktioner" / "Instructions" | the text "Så här går det till" / "How it works", and below it an empty text |

- Nothing to answer with can be added, and there is no time, points, clues or "save as a type". A page needs one thing to show. The preview has no answers, and a button to go on.
- **On the quiz's page** an entry says "Infosida" where a question says "Fråga 3", and the questions are numbered without the pages, also in "Flytta upp fråga 3" and where sharing says which question is wrong. A page is moved, changed and deleted as a question.

- **Before any question** the host can add a page from the quiz's page: the studio opens with the two starts, and saves with `before`.
- **Last,** a button beside "Lägg till fråga" / "Add question" opens the studio with the two starts only.

### The suggestion to add a page

A line on the quiz's page, before a question: "Reglerna ändras här." / "The rules change here.", with the buttons "Lägg till en infosida" / "Add an info page" and "Nej tack" / "No thanks". It stops nothing, and comes from what is shown: the server knows nothing of it.

Each question is held against the rules before it. Before the first, those are the quiz's timing and no minus.

- **The timing:** played is `limit` where `speed` is set (its own, else the quiz's) but there are several parts or clues. Such a question, where `speed` is the rule before it, gives no line for its timing and leaves the rule as it was. Otherwise the timing differs if what is played is not the rule, and is then the rule. So a question of several parts among others gives no line by itself, and what players have been told is true of every ordinary question that follows.
- **The minus differs** if `wrong` or `missed` is not that of the **question** before it, 0 if left out, and 0 for a question with one part, where minus does nothing.

If either differs, and no page stands right before the question, the line is there. In a run of questions alike only the first differs from the one before, so there is one line. Going back to the earlier rules is a change too.

**The button** adds a page with `before`, at once, and the focus goes to it. Its texts are in the language that the host uses then, and are ordinary text from then on. One area, a block for each line, and only about what differs:

| When | sv | en |
|---|---|---|
| first question | Så här går det till | How it works |
| otherwise | Nya regler | New rules |
| timing, `speed` played | Snabbare rätta svar ger mer poäng. | Faster right answers score more. |
| timing, `limit` played | Det finns en tidsgräns, men snabbhet ger inga extra poäng. | There is a time limit, but speed gives no extra points. |
| timing, `none` | Ingen tidsgräns. | No time limit. |
| minus, `wrong` above 0 | Minuspoäng för varje fel: 5 | Points lost for each wrong answer: 5 |
| minus, `missed` above 0 | Minuspoäng för varje missat svar: 5 | Points lost for each missed answer: 5 |
| minus, now both 0 | Inga minuspoäng. | No points are lost. |

**"Nej tack"** covers the whole quiz: no question of it then has a line whose page would say the same. A different change still has its line, and the buttons that add a page stay. What was declined is kept in the browser, by user name and quiz, as what the page would have said, not as its words: so it holds in both languages, and another device suggests it again.

## At an upgrade

- Quizzes, types, games, results and history need no migration. `share` gets `pages`, `[]` for those that exist, and `share_run` gets `page`, 0.
- **A browser tab from before,** until it is loaded anew: in a game with pages the host's has no button on a page, and a phone shows nothing of it, but goes on at the next question. Practice goes on without pages. A quiz that holds a page cannot be shown on its page or to an administrator. Running games and shares have no pages, so none of them is caught by the upgrade.
