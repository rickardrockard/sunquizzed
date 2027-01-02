# Studio

Every question has a `design` (ADR 0027, 0030). [Authoring](authoring.md) and [live game](live-game.md) hold the rest. **Being built: all from "Map" to "Clues", in the order of the tasks.**

## A design

```json
{"rows":[
  [{"id":"a1","blocks":[{"id":"b1","block":"text","text":"Which flag is Norway's?"}]}],
  [{"id":"a2","blocks":[{"id":"b2","block":"media","file":"5f0c....jpg","width":1600,"height":1200}]},
   {"id":"a3","blocks":[{"id":"b3","block":"text","text":"The left"},{"id":"b4","block":"text","text":"The right"}]}]],
 "asks":[{"id":"k1","do":"click","blocks":["b3","b4"],"pick":"one","right":["b3"]}]}
```

| Value | Limits |
|---|---|
| `rows` | each 1-3 areas; 1-8 areas and at most 30 blocks in all |
| `blocks` of an area | at least 1 |
| `id` | 1-36 from `a-z0-9-`, once in the design; the client makes random ones, as players see them |
| `text` | 1-300 characters |
| `file` | an own picture, a flag (see "Flags"), or as in "Sound and video". The server adds `width` and `height` |
| `asks` | 1-4, or none: an [info page](pages.md); a block is in at most one. More than one: see "Several parts" |
| `asks[].blocks` | for `click` 2-12 ids of blocks |
| `pick` | `one` or `many` |
| `right` | at least 1 of `blocks` |

`pick` `one`: the player picks one, and any in `right` is right. `many`: exactly those in `right`.

Faults have pointers such as `/design/rows/1/0/blocks/0/text`. An id in `asks` that is no block, and any field, `block` or `do` not named here, is `unknown`: nothing in a design is dropped, except `width` and `height`, which the server sets.

Clients leave out empty blocks, and areas without blocks, before they send.

### Several groups of choices

M18. Each `click` is a group with its own blocks, `pick` and `right`, and is one part: "Which country, which capital, which flag" is three. The server has always taken this; points, minus, counts and practice work by ask. Only the studio made one group of everything.

**On all screens**

- Letters begin at A in each group.
- A group is called what the last text before it in the design says, if that is in no ask or `to`, has no `step` and no other ask stands between; otherwise "Val 2" / "Choice 2". So in the list of points, and for screen readers, where the group is a `group` with that name.

**On a phone** groups stand below one another in the order of the design, each under its text. With several, texts of at most 16 characters stand two by two; a group where a word would then be broken stands one below the other, as the client measures it. A press chooses and can be changed; one button sends all, and asks first if a group is left out, as with other parts. Nothing scrolls by itself.

**In the studio**

- An area where players pick is a group of its own. "Hör ihop med" / "Belongs with" in its panel joins it to another group, as for answers in two columns. One or several answers, and what is right, are set for each group.
- "Lägg till en grupp svar" / "Add a group of answers", beside the buttons for areas, adds an area with an empty text and below it one with two empty answers; an empty last area takes the text. With room for one area only (a design has at most 8), it adds the answers alone, and the group goes by its number. It is off when there is no room for the answers, or are 4 asks.
- A stored ask over several areas opens as one group, and is saved with the same ids. Two `click` in one area cannot be opened, as today.
- What is left to do names the area.

## Flags

M18, ADR 0037. **For the host a flag is a building block of its own,** beside text, picture, map and the others (the user, 2027-01-02). It is stored as a `media` block of the `kind` `flag`, whose picture comes with the app. There is one for each of the 197 countries with `"state":true`:

```json
{"id":"b2","block":"media","kind":"flag","file":"0b6e3c1a-....webp"}
```

```
GET /api/flags       200 {"flags":[{"country":"NO","file":"0b6e3c1a-....webp","width":1600,"height":1164}]}, by file; needs login
GET /media/{file}    the picture, for anyone, kept for a day
```

- **Anyone may use a flag,** wherever a picture may be. It is nobody's file: not in "own files", no space used, never `media_in_use`. Only flags end in `.webp`. Another name that does is `unknown`.
- **The name is random,** made once for a country and never given to another. Live games, shared quizzes, practice, history and copies hold it as it is. A flag that changes keeps its name.
- **`kind`** is set by the server from the file, as for a sound. **In a type** `file` is left out, as always, and `kind` may stand without it: the empty place is for a flag. It can be filled with anything.
- **Its size tells nothing early:** while a flag to answer with is hidden, its `width` and `height` are 3 and 2, whatever it is. Clients give a flag in an ask, or in `to`, a box of 3:2 at all times, with the whole flag in it. Elsewhere it has its own proportions. It is never cut or stretched, and is seen against a page of its own colour.
- **Clients fetch a flag only when it is shown,** and never say or write which it is, except to the host in the studio and on the quiz's page.
- **Once closed,** and in the history and what practice answers, the server adds `"country":"NO"` to the block, never before. It is not stored, and is `unknown` in a request.

**For a screen reader** it is "Flagga" / "Flag", after its letter if it has one. Once closed it is "Flagga: Norge", by the map's name of the country, as everywhere. Someone who cannot see cannot answer by the flag alone; the help says so to hosts.

**In the studio** "Flagga" / "Flag" is in the menu "Lägg till" of every area, with a line that says what it is for, and in "Annat". The new block has a field that finds countries as a typed answer does ("Suggestions"), each with its flag; the host is told which flag a block holds, and can change it. In an area with flags to answer with, the button for one more answer adds a flag. An empty flag block is left out on saving, as an empty picture.

## Map

```json
{"id":"m1","block":"map","view":{"west":-25,"south":34,"east":45,"north":71},"country":"SE","layers":["borders","regions"],
 "marks":[{"area":"SE-M"},{"lat":59.33,"lon":18.07,"name":"Stockholm"}]}
{"id":"k1","do":"pin","blocks":["m1"],"right":{"area":"BF"}}
{"id":"k1","do":"pin","blocks":["m1"],"right":{"lat":42.7,"lon":23.32,"name":"Sofia","full":50,"none":1000}}
```

| Value | Limits |
|---|---|
| `view` | what is shown, in degrees: west < east, south < north, within 180 and 85, at least 0.05 each way. The whole world or a country is only a box that the studio fills in |
| `country` | left out, or the id of a country that has regions, which can then be drawn |
| `layers` | 0-9, once each, of `borders`, `names`, `capitals`, `towns`, `townNames`, `water`; and with `country`: `regions`, `regionNames`, `around` (the countries around it), otherwise `invalid`. Coasts are always drawn |
| `marks` | left out, or 1-100 areas or places that stand out from the start, on any map, also one that is not answered on |
| `blocks` of a `pin` | 1, a map |
| `right` | an area or a place; a place has also, in km, `full` 1-5,000 and `none` from `full` to 20,000 |
| an area | `area`: the id of a country or region, otherwise `unknown` |
| a place | `lat` within 85, `lon` within 180, `name` 1-100 characters |

A question can thus mark something on the map and ask for it in any way: a map with `marks`, and answers to click on.

**Right.** An area: the pin is inside its outline, with no margin (user, 2026-12-30): what is drawn is what is judged, in the same files. A country of tiny scattered islands has a thin line around each group, and all inside it counts. A place: share 1 within `full`, 0 from `none`, evenly between.

**Partly right is rounded down:** points are `round(max × speed)` with the share 1, and otherwise `floor(max × share × speed)`. So with 1 point only a fully right answer counts.

**In a type** `marks` and `right` are `invalid`; the rest is part of the layout.

**While reading,** a map in an ask is `{"id":"m1","block":"map","hidden":true}`, and clients begin to fetch its files.

**Until the question is closed** the server leaves out, for all, the host's screen too:

- from `layers`, those that name what is right: `names` for a country, `regionNames` for a region, `townNames` for a place;
- `name` in `marks`. Clients then draw no name for anything marked.

The id of a marked area remains, as a browser needs it to draw; one who looks inside the browser can read it. Clients never write the name of a town that has the name of its country or region, on a map with an ask or marks: they cannot know whether that matters.

**`answer`**: `{"k1":{"lat":42.1,"lon":23.9}}`; the server keeps 4 decimals. **`solution`**: `{"k1":<right>}`; clients tell the distance to a place themselves.

**`answers.given`**, for the host once closed, in place of `counts` for that ask: `{"k1":[{"answer":{"lat":42.1,"lon":23.9},"nickname":"Åsa","share":0.94}]}`, most right first, then by arrival.

**Files:** `GET /api/map/<hash>/<file>`, see `scripts/map/README.md`. The hash is `mapVersion` in `GET /api/info`. Fetched only by pages that show a map; names and regions only when needed.

## Several parts

A question has a **part** for each thing that is judged by itself: a `click`, `pin` or `type` is one part, `name` has one for each mark, `place` and `drag` one for each block. At most 250 in all. Its maps have at most 500 marks in all.

**With one part** all is as before: `maxPoints`, share and speed.

**With more,** `maxPoints` is for each right part, and a design may hold `"minus":{"wrong":10,"missed":5}`, each 0-2000, 0 if left out:

```
points = max(0, floor(sum of shares × maxPoints) - wrong × minus.wrong - missed × minus.missed)
```

- A part is right with a share above 0, wrong with 0, missed when not filled in. `click` with `many` stays all or nothing.
- Speed gives nothing: the state's `timing` is `limit` where the quiz has `speed`.
- An answer may leave out asks and parts, but not all.
- `result` has `right`, `wrong` and `missed` beside `share` (the sum by the number of parts) and `points`.
- `result.maxPoints` is what the answer could give at the clue where it was sent, without an answer the current clue's. In the history the question's `maxPoints` is the same, without an answer and in older games the question's own.
- `result` and the history have `shares`, by ask: `{"k1":{"b2":1,"b3":0.5},"k2":1}`, the share of each part by what the answer calls it (block or mark), or of an ask that is one value. A missed one is left out. The player's own only, once closed.
- `timeLimitSeconds` is 5-600.

**Points of their own** (ADR 0036, M17). Any mix of asks can have one of these, in a design with more than one part, otherwise `invalid`:

```json
"asks":[{"id":"k1","do":"type","points":1, ...},{"id":"k2","do":"click","points":3, ...}]
"pointsByCount":[1,3,5]
```

- **For each answer:** `points` of an ask, a whole number 0-2000, is for each right part of that ask, in place of `maxPoints`. An ask without it has `maxPoints`. Shares and `minus` work as above: `floor(sum of share × points of its ask)`, then less the minus.
- **By number right:** `pointsByCount` has one whole number for each part, 2-20 parts, each 0-2000 and never less than the one before, the last above 0. The points are those at the number of right parts, 0 for none. A part is right with a share above 0, as in `right`; the studio therefore asks for one distance only, `none` = `full`. `maxPoints` is the last number, otherwise `invalid`. Not with `minus` or with `points` of an ask.
- Neither with clues (`invalid`), nor in a type, which leaves them out.
- **Faults** point at `/design/asks/0/points` or `/design/pointsByCount` (also `/design/pointsByCount/0`). A list with a number too few or many for the parts is `too_few` or `too_many`, with the number of parts. Beside `pointsByCount`, `minus` and the points of an ask are `invalid` where they are. A wrong `maxPoints` is at `/maxPoints`.
- All see them while the question is open, as they see `maxPoints`.

**What is filled in is kept,** in every question, also with one part (ADR 0038). `PUT G/draft {"questionNumber":2,"answer":{...}}` gives 204, for players, with an answer as above, except that every ask may be left out: `{}` forgets the draft, as when all is unchosen. The last one counts. A client sends it at most once a second, and at once when it is about to be hidden. While the question is open the state has it as `draft`, for that player only, so that a reload loses nothing.

- **When the question closes** in any way, a draft is the answer of a player who sent none, judged as any other; a typed text that is not listed goes to the host. It is timed as an answer sent at that moment, so that not sending never gives more than sending. With clues it has the points of the last step.
- **That player's state** then has it as `answer`, and `"fromDraft":true` beside it, until the next question. Without a draft both are missing. Sending the same answer again is 204.
- **Errors:** before or after the question `question_closed`; with an answer, one from a draft too, `already_answered`; also `not_playing` and `validation_failed`, which keeps the draft before it.
- A draft counts neither as `received` nor for closing early, and is lost in a restart as other open answers are.

## Typing

```json
{"id":"f1","block":"field"}
{"id":"f1","block":"field","number":true,"unit":"metres"}
{"id":"f1","block":"field","list":"countries"}
{"id":"f1","block":"field","list":["Oslo","Bergen"]}
{"id":"k1","do":"type","blocks":["f1"],"right":{"texts":["Oslo"]}}
{"id":"k1","do":"type","blocks":["f1"],"right":{"value":2097,"full":0,"none":1000}}
{"id":"k1","do":"type","blocks":["f1"],"right":{"items":["BF"]}}
```

A field is in exactly one ask. `list` is `countries`, `places`, `regions/<country id>`, or 2-500 different texts of 1-100 characters.

| The field | `right` | Answer | Judged |
|---|---|---|---|
| plain | `texts`, 0-20: without any, the host judges all | a text, as in live game | by the texts, then the host (ADR 0015) |
| `number` | `value`, `full`, `none`: 0 ≤ `full` ≤ `none` | a number | share 1 within `full` of `value`, 0 from `none`, evenly between |
| `list` | `items`, 1-20: ids, or the texts of an own list | one id or text of the list | in `items` or not |

Numbers are within ±10^12 with at most 6 decimals. `unit` is 1-20 characters. In a type, an own `list` is left out if the host does not tick it, and `right` is refused.

**Suggestions** come from the whole list, so that they say nothing about what is right: after 2 letters (1 if the list has at most 50), those whose name, name in the other language or `also` begins with what is typed, then those with a word that does, each by alphabet; at most 4 are shown. Case, accents and signs do not matter. Only what is in the list can be sent: chosen among the suggestions, or typed in full as one entry alone is shown, whatever the case. With right or wrong at once, what is typed in full counts on Enter or on leaving the field.

**Rulings:** `groups` and what `rulings` sends have `ask` beside `key`.

## Naming on the map

`{"id":"k1","do":"name","blocks":["m1"]}`: the player names each mark on the map. It has no `right`, in a type neither: the marks are right.

- A mark that is a place must have `"place":"p1159151573"`, an id in `places.json`, beside `lat`, `lon` and `name`.
- While the question is open, the state has a stand-in, `m<index>`, as `place`; `answer` and drafts are keyed by it, and the id itself is accepted too.
- The list to choose from is all countries, all regions of the countries that marked regions are in, and all places, for each of the three that is marked.
- **`answer`**: `{"k1":{"BF":"BF","ML":"NE"}}`: by the mark's id, the id chosen. **`counts`**: `{"k1":{"BF":17}}`: how many were right. **`solution`**: `{"k1":["BF","ML"]}`.

**A set by rule.** A map may have `"set":{"what":"countries","of":"africa","islands":false,"except":["EG"]}`, whose areas are marks too, before those in `marks`:

| Value | |
|---|---|
| `what` | `countries`, `capitals` or `regions` |
| `of` | `africa`, `asia`, `europe`, `north-america`, `south-america`, `oceania` or `world`; for `regions` a country's id |
| `islands` | with small island countries; `false` if left out |
| `except` | 0-250 ids, of countries also for `capitals` |

Members are countries with `"state":true` whose `continents` holds `of`. Those with `of` in `sides` lie on two continents: the studio lists them with a switch each, which writes to `except` or `marks`. A set is stored as it is, so that a correction of the data reaches it; a game expands it into `marks` when it starts, and state, history and saved games have only `marks`. A set and marks together are 1-250 in an ask.

## Scale

```json
{"id":"s1","block":"scale","min":1900,"max":2000,"unit":"","growing":false}
{"id":"s1","block":"scale","min":0,"max":5000,"unit":"m","falling":true}
{"id":"s1","block":"scale","min":-5000,"max":500,"years":true}
{"id":"s1","block":"scale","low":"few","high":"many"}
{"id":"k1","do":"place","blocks":["b1","b2"],"on":"s1","rule":"near","right":{"values":{"b1":1969,"b2":1989},"full":0,"none":20}}
{"id":"k1","do":"place","blocks":["b1","b2"],"on":"s1","rule":"order","right":{"values":{"b1":1,"b2":2}}}
```

- A scale has numbers, `min` < `max`, or words, 1-40 characters each. `growing`: each step is as many times larger; `min` is then above 0.
- `falling` (M17): drawn with `max` first. Only the drawing changes: values, answers and both rules are the same. For numbers only.
- `years` (M17): the numbers are years, whole ones, those below 0 before Christ: clients write -30 as "30 f.Kr." or "30 BC", and the others as "e.Kr." or "AD" where the scale has both. 0 is allowed and written "0"; distances are plain subtraction. Not with `unit`, `growing`, `falling` or words, otherwise `invalid`.
- `blocks`: 1-12 texts or pictures, for `order` at least 2. A scale is in exactly one ask.
- `values`: one for each block, for numbers within the scale. Words only have `order`; their values may be any.
- **`near`:** the distance is `|a - b|`, or with `growing` in percent, `100 × (max(a/b, b/a) - 1)`: share 1 within `full`, 0 from `none`, evenly between.
- **`order`:** what need not be moved, the longest run in the right order, is right. Equal values may stand either way.
- **`answer`**: `{"k1":{"b1":1967,"b2":1991}}`; with words from 0 to 1. **`solution`**: `{"k1":{"b1":1969,"b2":1989}}`. **Once closed** the host has `given`.

## Dragging

```json
{"id":"k1","do":"drag","blocks":["b5","b6"],"to":["b1","b2"],"right":{"b5":"b2","b6":"b1"}}
{"id":"k1","do":"drag","blocks":["b5","b6"],"to":["a2","a3"],"right":{"b5":"a2","b6":"a2"}}
```

- `blocks`: 2-12 texts or pictures. `to`: 2-12 other blocks, which take one each (**pairs**: values in `right` differ), or 2-8 areas, which take any number (**sorting**). None of `to` is in an ask.
- **`answer`** and **`solution`** look like `right`. **`counts`**: `{"k1":{"b5":11}}`: how many put it right.

**The order in the design tells what is right.** Until the question is closed the server sends the blocks of a `place` or `drag`, in their area and in `asks`, sorted by id, which is random. The studio gets them as stored.

## Clues

Text, pictures and layers of a map can come later, in every kind of question:

```json
{"id":"b2","block":"text","text":"Its capital is Wellington.","step":2}
{"id":"m1","block":"map","layers":["borders"],"layerSteps":{"borders":3}, ...}
```

- `step` 2-8, or left out: from the start. Not on a block in an ask, or in `to`. Every step up to the last shows something new, also a part of a sound or video, otherwise `invalid`.
- `stepPoints`, in the design: the points from step 2 on, as many as there are later steps, each 0-2000 and never more than the one before; required exactly when there are later steps. `maxPoints` is for step 1. In a type `step` stays, and `stepPoints` is refused.
- **Points** are those of the step at which the answer arrives, for a draft the last. Speed gives nothing.
- `timeLimitSeconds` is for each step, longer where a sound or video plays in parts. 1 s after it, or when the host advances, the next step comes; after the last, the question closes. With the timing `none` only the host brings them.
- All get a clue at the same time, and the first answer is final (user). The question closes early when all have answered.
- `replaceClues`: `true` or left out, in a design with later steps, not in a type, otherwise `invalid`. Left out, all that has come stays, each in a room of its own from the start. With `true`, **a new clue takes the place of what was shown before it in the same area**; the clues of an area share one place, as large as the largest. It changes only what the app draws: times, points and what the server sends are the same. Not taken: a block with `"stays": true` (only a text or a picture, sound or video without `step`, not in a type, otherwise `invalid`; the studio says "hela tiden"), maps, a sound or video whose later parts are clues, and an area with an answer to pick, pin or drag. Nothing is read from the texts. The studio first suggests what stays, by where things stand. Once closed, and in the history, the last clue stays.

**State:** `question` has `step` and `stepCount`; `maxPoints`, `timeLimitMillis` and `timeLeftMillis` are those of the step. A block still to come is `{"id":"b2","block":"text","step":2,"hidden":true}`, and a layer still to come is only in `layerSteps`, for all, the host's screen too.

**`advance`** from `QUESTION_OPEN` has `"step":1`, the step shown; another one is `game_moved_on`.

## Sound and video

ADR 0033. Not built yet: M13.

```json
{"id":"b1","block":"media","file":"9a1e....m4a","kind":"sound"}
{"id":"b1","block":"media","file":"9a1e....m4a","kind":"sound",
 "parts":[{"from":0,"to":10},{"from":14.5,"to":20},{"from":62.5,"to":75,"step":2},{"from":180,"to":190,"step":3}]}
```

| Value | Limits |
|---|---|
| `file` | an own sound or video; at most 3 such blocks in a design, none in an ask, `to` or `on` |
| `kind` | `sound`, `video` or `flag` ("Flags"), set by the server; a picture has none |
| `parts` | left out: all of the file. 1-12, played in this order, which need not be that of the file. Not on a picture |
| `from`, `to` | seconds with at most 2 decimals, 0 to 14,400, at least 0.5 apart. After the end of the file is no fault: it is played to its end |
| `step` of a part | as in "Clues", and not before the block's own. At least one part comes with the block |

In a type `parts` is `invalid`, and `kind` may stand without a `file`, to say what the empty place is for. It can be filled with anything.

**Who plays** is the quiz's `playback`:

- `host`: the big screen starts the first sound or video by itself when it appears, already while reading. Players can play it on their phones too, except one with `parts`: until the question is closed the server leaves out its `file` for players, whose phones say that it plays on the big screen.
- `players`: a button on each phone; the big screen plays nothing. Quizzes to do on one's own are always so.

Nothing plays by itself after a reload, or once closed; then all can be played again. Only one plays at a time. Phones fetch nothing before a press.

**Between parts** half a second of silence, a video then keeps its last picture. The button plays them all, from the first.

**Parts as clues:**

- When a clue comes, what plays stops, and the parts of that clue are played, alone. With `players`, and where the browser refuses, the button for them is the prominent one.
- Every clue so far has a button of its own, so that earlier parts can be heard again. A player who joins late or reloads gets the same buttons, and nothing by itself.
- A part still to come is `{"step":3,"hidden":true}`, for all, the big screen too: no times, and nothing about what it is. A part counts as something new in its step.
- **Time:** the clock of each clue runs from when it comes, but its limit is `timeLimitSeconds` and what its parts take: their lengths, the silences between them, and 1 s, rounded up. For step 1 less the reading time. `timeLimitMillis` holds the sum. A block without `parts` adds nothing, as the server does not know its length.
- The points are those of "Clues": the first answer is final, also while a part is playing.

**"The time starts when it has been played,"** without clues, is a choice in the studio that sets `readingTimeSeconds` to the same sum. It is shown as chosen when they are equal, and follows when the parts change. A question with a design may therefore have 0-300 s. A host who pauses does not stop the clock.

**What gives the answer away:** a file's name is random, and titles in it are removed (ADR 0016). `name`, as the host sees it, is never sent to players. With `players`, a phone has the address of the whole file: the app plays only the parts so far, but someone who looks inside the browser can hear the rest, also of coming clues. The studio says so where parts are chosen, and that a file for each part avoids it.

**A video on phones** may be 50 MB, for each of them. Where the quiz plays on phones, the studio says so with the file's size, by the video and by the choice of `players`.

**In the studio,** also on a phone: the file comes from own files, an upload or a [link](links.md). It is played with a line to drag in. "Lägg till en del" gives a part with the buttons "Börja här" and "Sluta här", which take the time being heard; exact times to write as `1:02.5`, with 0.1 s less or more on each side; "Spela delen"; which clue it comes with; and up, down and remove. "Spela allt" plays as in the game. Without parts it says "Hela filen spelas". A fetch that is under way shows in the block; the file lands among the own files if the page is left.

## Quizzes that come with the app

```
GET  /api/ready-quizzes?language=sv          {"quizzes":[{"id":"europe-countries","title":"Europas länder","questionCount":1,"parts":47,"partsWithoutSmallIslands":46}]}
GET  /api/ready-quizzes/{id}?language=sv&smallIslands=false   a quiz as in authoring, without version; questions without id
POST /api/quizzes {"readyId":"europe-countries","language":"sv","smallIslands":false}   201, an own copy
POST /api/games {"readyId":"europe-countries","language":"sv","smallIslands":false}     201, played as it is
```

**Flags** (M18): `africa-flags`, `asia-flags`, `europe-flags`, `north-america-flags`, `south-america-flags`, `oceania-flags`, listed last.

| Id | sv | en |
|---|---|---|
| `africa-flags` | Afrikas flaggor | Flags of Africa |
| `asia-flags` | Asiens flaggor | Flags of Asia |
| `europe-flags` | Europas flaggor | Flags of Europe |
| `north-america-flags` | Nordamerikas flaggor | Flags of North America |
| `south-america-flags` | Sydamerikas flaggor | Flags of South America |
| `oceania-flags` | Oceaniens flaggor | Flags of Oceania |

- One question for each country whose `continents` holds it: "Vilket lands flagga är det här?" / "Which country has this flag?", the flag, and four names to pick one from. `speed`, 1000 points, 20 s, 3 s to read.
- The other three are of the same continent. No two of the four have flags that look alike, by the groups in `scripts/flags/alike.json`. Only a small island country has small island countries among the others, and as many as its continent allows.
- A script draws options and order once, and the files are committed: practice needs them to stay the same. The right answer is as often at each letter, as far as the number allows.
- Without small islands their questions are left out. None for the whole world: a quiz has at most 100 questions.

They need login. An unknown one is `quiz_not_found`. `smallIslands` is optional, `true` if left out: a set of countries or capitals has the small island countries. `parts` is how many are answered with them; `partsWithoutSmallIslands` is there only if the quiz has any. To take one question into an own quiz, the client reads it and adds it as any other. They are files in the backend with texts in both languages, checked by a test as any quiz is. A new version of the app may change them; copies and history are the host's and never change. An id is never used for another quiz.

## In a quiz

A question holds its `design`. Files in it count as used.

## Types

`POST {"name":"...","design":{...}}` stores a layout: 201, or 200 with the equal type that exists.

- `text` may be left out or empty: the host fills it in. Such a text is stored without `text`.
- `file`, `width`, `height` and `right` are refused as `invalid`.
- The server renumbers ids by order: areas `a1`, `a2`, blocks `b1`, asks `k1`. Clients give a copy new ids.
- **Equal** means the same after renumbering, where neighbours in an area that are empty, of the same `block` and in the same ask count as one. So the number of answers makes no difference, but a stored text does.

**Built in,** with fixed ids, in this order:

| Id | Name | Layout |
|---|---|---|
| `7c1e5a90-3b64-4d2f-9e18-a05d6f2b8c31` | True or false | text; picture; click one: "True", "False" |
| `d2f80b47-6a1c-4e95-8b73-1c9e4a7f5d62` | Pick the right answer | text; click one: 4 texts |
| `4b96e3d8-0f52-47ac-a6c1-e83b7d15f9a0` | Pick the right picture | text; click one: 4 pictures |
| `f05a7c26-91de-4b38-b4f7-52d8c06e3a19` | Picture beside the answers | text; picture beside click one: 3 texts |
| `6bb34e90-1363-486d-a292-ede9e9421bfa` | Pin on the map | text; pin on a map: `view` -180, -60, 180, 80, `layers` `borders` |
| `597ea1de-b2e1-47f0-8bc0-26ff50c78802` | Name on the map | text; `name` on a map like the one above |
| `7c2a35f5-2903-402c-aaaa-d74e5609bdaf` | Place on a scale | text; scale 0 to 100, `near`: 3 texts |
| `d82a8edc-3885-496b-83fa-496eb8167181` | Make pairs | text; 3 texts beside 3 to drag, `to` the texts |
| `ce04529c-84e7-40cf-80e6-fc73316a634a` | Sort into groups | text; two areas with a text; 4 to drag, `to` the areas |
| `faddf717-1524-4554-9bb6-dc9a24a08fbd` | Write the answer | text and a plain field |
| `84a175a1-edf5-4947-80e9-331dd3987e9d` | Clues | text, and texts with `step` 2 and 3; a plain field |
| `82d5acdf-f82c-44ff-b99f-14a6cc9a1ab5` | Listen and answer (M13) | text; an empty place for a `sound`; a plain field |

Clients translate `questionType.<id>.name` and `questionType.<id>.texts.<block id>`. A question copied from one holds the host's language.

## Live state

`question` has `design`, without any `right`.

- **While reading,** `design` is there, and each block named in `asks` (not in `to` or `on`) is `{"id":"b3","block":"text","hidden":true}`, with `width` and `height` for a picture. If that hides all blocks, reading is skipped.
- **`answer`** in `POST G/answers` and in the state, for `click` `{"k1":["b3"]}`: ids each once, only one with `pick` `one`; stored in the order of the design.
- **`solution`**, once closed: `{"k1":["b3"]}`.
- **`answers.counts`**, once closed: `{"k1":{"b3":11,"b4":3}}`, 0 included.
- `groups` and rulings only for a plain field.

`played/{gameId}` in the history has `design`, `solution` and `answer` likewise.

## Trying a quiz

```
POST /api/games {"quizId":"01a2...","trial":true}   201 {"pin":"482913","token":"...","playerToken":"..."}
```

A real game with one player, who has joined already as the account's nickname, or else its user name. Unlike others:

- Joining it, or looking up its PIN, is `game_not_found`, and `GET /api/games` leaves it out.
- It is never saved: not in `saved_game`, the history or the metrics. It is gone after a restart.
- An account has one at a time: a new one ends the last. It does not count for `too_many_games`.
- `trial` is `true` in the state, for both; without it the field is missing. `publicUrl` is missing.
