# Live game

ADR 0008. Blocks, points and errors: [architecture](../architecture.md). `G` is `/api/games/{pin}`.

## Commands

```
POST   /api/games {"quizId":"01a2..."}   201 {"pin":"482913","token":"..."}
POST   G/players {"joinId":"5f0c...","nickname":"Åsa","asAccount":true}   201 {"token":"..."}
POST   G/answers {"questionNumber":2,"answer":{"selected":["a"]}}   204 player
POST   G/advance {"state":"QUESTION_OPEN","questionNumber":2}       204 host
POST   G/rulings {"questionNumber":2,"rulings":[{"key":"oslo","correct":true}]}   204 host
POST   G/finish                          204 host
DELETE G/players/{playerId}              204 host, also if already gone
```

**Identity.** A random token proves host or player. Send it as header `Game-Token`, never in a URL. Join: `/play/{pin}`.

## Connection

WebSocket `/api/live`, ignoring sessions, STOMP 1.2, token as `passcode` in `CONNECT`, heartbeats every 5 s. Clients may only subscribe to `/user/queue/game`, once per connection, and never send.

**Refused connections** get a STOMP `ERROR`, the code as `message`. On `game_not_found` or `player_removed`, forget the token; otherwise reconnect. A token has at most 10 connections, then `too_many_connections`: wait for a press. No token: 5 s; 250 per address, 400 in all; the busiest address loses its oldest.

## State

```json
{"revision":41,"role":"player","state":"QUESTION_CLOSED","quizTitle":"Huvudstäder",
 "questionNumber":2,"questionCount":10,"playerCount":15,
 "question":{"typeId":"0d78...","timing":"speed","timeLimitMillis":20000,"timeLeftMillis":14250,"maxPoints":1000,"playback":"host",
  "content":[{"block":"text","text":"Capitals?"}],
  "input":{"block":"choice","multiple":true,"options":[{"id":"a","text":"Oslo"},{"id":"b","text":"Bergen"}]}},
 "solution":{"block":"choice-match","correct":["a"]},
 "me":{"nickname":"Åsa","points":1730,"rank":3},
 "playing":true,"answer":{"selected":["a"]},"result":{"share":1,"points":856},
 "answers":{"received":12,"expected":15,"counts":{"a":11,"b":3}},
 "players":[{"id":"01a5...","nickname":"Åsa","connected":true}],
 "publicUrl":"https://quiz.example.com",
 "leaderboard":[{"rank":1,"nickname":"Bo","points":1900,"gained":930}]}
```

Sent on subscribing and on changes, whole; ignore a lower `revision`. Inapplicable fields are left out:

- `question`: all, until the next opens or the game finishes. In it:
  - `playback`: always, also without media; the quiz's setting
  - `timeLimitMillis`: unless the timing is `none`; `timeLeftMillis` then only while open
  - while reading: no `input`, but `readingTimeMillis` and `readingTimeLeftMillis`
- `solution`: all, once closed
- `me`: players, always; counts a question once closed
- `playing`, `answer`: players, with `question`; `answer` once sent
- `result`: players who are `playing`, once closed; 0 points without an answer; missing until the host has judged
- `answers`: host, with `question`; `counts` once closed, 0 included: for `choice` how many picked each option, for `pairing` how many paired each left id rightly; `groups` at once, for `free-text`, by first arrival: `[{"key":"oslo","text":"Oslo","count":3,"correct":true}]`, without `correct` while it waits
- `playerCount`: all, always; `players` and any `publicUrl`: host, always
- `leaderboard`: all, in `LEADERBOARD` and `FINISHED`: every player, by points; ties share a rank (1, 1, 3); `gained` is the points from the latest question, 0 without any

## Steps

`LOBBY → QUESTION_READING → QUESTION_OPEN → QUESTION_CLOSED → LEADERBOARD → QUESTION_READING`; the last question goes from closed to `FINISHED`. `advance` takes the step after the state it names, or gives `game_moved_on`. `finish` works in any state; an open question then gives no points.

**Reading** lasts `readingTimeSeconds`, skipped at 0 and with `none`. Only time ends it: `advance` naming it gives `game_moved_on`.

**Closing.** A question closes when the host advances, 1 s after any time limit, or when `received` equals `expected`, not 0. Only players still in the game count. `expected` counts `playing` players who are connected or have answered, but with `none` all `playing`, as phones sleep. Players count as connected for 10 s after joining and after losing their last connection.

**Rulings** (ADR 0015) are taken for the current question from `QUESTION_OPEN` to `LEADERBOARD`, 1-200 at a time, otherwise `game_moved_on`. The last per `key` counts, also against `accepted`, changing points at once. Unknown keys are ignored. `advance` from `QUESTION_CLOSED` gives `answers_waiting` while a group lacks `correct`; `finish` works. `accepted` in `solution` follows the rulings.

## Answers

Final, and timed on arrival. A `choice` answer is `selected`: one or more option ids, each once, only one unless `multiple`. A `free-text` answer is `text`, 1-100 characters, trimmed, NFC, runs of spaces made one, not all invisible. A `pairing` answer is `pairs`, `{"3f0a...":"9c1e..."}`: every left id, each with a right id of its own. Checks run in this order:

1. The same answer, for text also in another case, is stored for that question: 204 in any state, for retries
2. Another one is stored: `already_answered`
3. The question is not open: `question_closed`
4. `not_playing`, then `validation_failed`; nothing is stored

## Joining

Nicknames lose needless invisible characters, then: trimmed, spaces single, NFC, 1-20 characters, not invisible, no Bidi_Control, unique ignoring case. 200 players, 1000 joins in all, not counting those removed unconnected; 240 new per address and minute. Unconnected after 30 s: forgotten, token too. Joining late, `playing` is false until the next question.

`joinId` is a random UUID from the client, kept secret and checked first: the same one again gives the same token, or `player_removed`. `asAccount` joins as the account or gives `login_required`; without it, as a guest. An account already in the game gets its token. Else a guest with this `joinId` gets the account.

## Restart of the backend

ADR 0021. A question that was being read or open is asked again: the game is back in `LOBBY` or in the `LEADERBOARD` before it, with a lower `questionNumber`, a higher `revision`, and no `answer` to that question. Points, places and rulings stay, and tokens still work. Forget what was sent for that question. The host goes on with `advance`.

## Endings

A game copies the quiz, and ends 30 minutes after the host was last connected, or after 24 hours. Finished ones: ADR 0020.
