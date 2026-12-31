# Authoring

All paths but `/media/{file}` need login. Others' quizzes: `quiz_not_found`. Blocks, errors: [architecture](../architecture.md).

## Quizzes

A question:

```json
{"id":"01a3...","typeId":"0d7835a3-52f2-4291-9a76-09498e903d3f","timing":null,"timeLimitSeconds":20,"readingTimeSeconds":3,"maxPoints":1000,
 "content":[{"text":"Capitals?"}],
 "input":{"options":[{"id":"a","text":"Oslo"},{"id":"b","text":"Bergen"}]},
 "scoring":{"correct":["a"]}}
```

Clients choose new questions' `id` (random UUID). Changes name the quiz's `version`, else `quiz_changed`.

| Value | Limits |
|---|---|
| Quiz | title 1-100 characters, at most 100 questions and 2 MB |
| Question, or a type's layout | 128 kB |
| `timeLimitSeconds` | 5-120; always required, but unused with `none` |
| `readingTimeSeconds` | 0-60 |
| `maxPoints` | 0-2000 |
| `text` in `content` | 1-300 characters |
| `options` | 2-6, each text 1-100 characters, `id` of 1-36 from `a-z0-9-` |
| `correct` | at least 1, only one unless `multiple` |
| `accepted` | 0-20 texts of 1-100 characters |
| `left`, `right` | 2-6, equally many, each text 1-60 characters, once per list ignoring case and spacing; `id` as above |

**Too large** (`question_too_large`, `quiz_too_large`) old ones stay readable, deletable.

**Timing** (ADR 0014) is `speed` (faster gives more), `limit` (only a time limit) or `none`; a new quiz has `speed`. A question's is null or missing while it follows the quiz.

**Points:** 1000 with `speed`, else 1; a change moves those.

**Playback** of sound and video: `host` (at first) or `players`.

`PATCH /api/quizzes/{id}?version=7` takes any of `title`, `timing` and `playback`. With none, `/title` is `required`.

## Question types

ADR 0018. Others' hidden types cannot be chosen; layouts listed: 4 MiB, smallest first. A type: `{"id":"0d78...","name":"Nordic country","own":true,"hidden":false,"content":[{"block":"text"}],"input":{"block":"choice","multiple":false,"options":[...]},"scoring":{"block":"choice-match"}}`

```
GET   /api/question-types       200 {"questionTypes":[...]}, oldest first
POST  /api/question-types       name, content, input; 201, or 200 with the equal type that exists
PATCH /api/question-types/{id}  name, hidden or both; 200, or question_type_not_found if not own
```

`name`: 1-60 characters. `content`: `text`, then 0-3 `media`. A `choice` needs `multiple`; ids of `options`: `a`, `b`, ..., so equal lists are equal.

## Media

```
GET    /api/media                 200 {"files":[...],"used":312000,"max":107374182400,"ownUsed":312000,"ownMax":10737418240,"limits":{"image":5242880,"sound":5242880,"video":52428800}}
POST   /api/media?name=beach.jpg  the bytes as body, not as a form; 201 with a file
DELETE /api/media/{file}          204, also if gone or another's; or 409 media_in_use
GET    /media/{file}              the bytes, for anyone, in ranges; or 404
```

Own files, largest first: `{"file":"5f0c....jpg","name":"beach.jpg","bytes":312000,"width":1600,"height":1200,"inUse":true,"quizzes":[{"id":"01a2...","title":"..."}]}`. `inUse` counts questions and running games.

- **`name`:** never refused; invisible characters removed, cut to 100, else `file`.
- **Kind** follows from the bytes; the extension tells it: `jpg`, `mp3`, `m4a`, `mp4`. Others, broken or fragmented: `unsupported_file`. Images are served upright.
- **Limits:** bytes as sent; over: `file_too_large`. `used` and `max` count everyone's files, `ownUsed` and `ownMax` the user's. 413 without `code`: a proxy.
- **In a question,** send `{"file":"5f0c....jpg"}`; the server adds an image's size. A missing file, or another's, is `unknown` at `/content/1/file`.
