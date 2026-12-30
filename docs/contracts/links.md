# Links: sound and video fetched by MeTube

ADR 0032. Not built yet: M13. A user gives a link to YouTube, the server has the host's own [MeTube](https://github.com/alexta69/metube) fetch it, and the file lands among the user's own files, as an uploaded one ([authoring](authoring.md#media)). Written against MeTube 2026.12.25.

## The setting

`METUBE_ADDRESS`, as `192.168.1.10:8081` or `https://metube.example.com/path`; without a scheme it is `http://`. Only from the environment, never from a request or the database. A user name, a query or a fragment in it refuses the start. Not set: no trace of it in the app, and all paths below are `not_found`.

It is off until an administrator turns it on. Then everyone with an account may use it.

```
GET /api/admin/metube   200 {"on":false,"version":"2026.12.25","keepsFiles":true}
PUT /api/admin/metube   {"on":true}  204
```

- `version` is missing if MeTube does not answer now. The address is not shown.
- `keepsFiles`: a file was still there after it was to be deleted. The page then says to set `DELETE_FILE_ON_TRASHCAN=ask` in MeTube.
- `GET /api/admin/overview` has `"metube":true` if the address is set, otherwise the frontend shows and asks nothing.
- Turned off, what is under way ends as `failed`, `metube_unavailable`.

`GET /api/media` has `"links":true` when it is set and on; otherwise the studio does not mention links.

## Fetching

```
POST   /api/media/links       {"url":"https://youtu.be/dQw4w9WgXcQ","as":"sound"}   201, a fetch
                              {"url":"...","as":"video","from":60,"to":150}         only this piece
GET    /api/media/links       200 {"links":[...]}, own, newest first
DELETE /api/media/links/{id}  204: stops it, or takes a finished one off the list; its file stays
```

`{"id":"6d29...","as":"video","state":"fetching","percent":41,"title":"Waterloo","seconds":168}`

| `state` | |
|---|---|
| `waiting` | for its turn, or for MeTube |
| `fetching` | `percent` 0-100, missing while not known |
| `saving` | the file is taken over and checked |
| `done` | `file`, as in `GET /api/media` |
| `failed` | `code` |

`title` and `seconds` are missing until known. The studio asks every second while one is under way. A fetch goes on if the page is closed. It leaves the list a day after it ended.

**`url`** is `invalid` unless it is `http(s)` on `youtube.com`, `www.`, `m.` or `music.youtube.com` with `/watch?v=`, `/shorts/`, `/live/` or `/embed/`, or on `youtu.be`, and has an id of 11 characters from `A-Za-z0-9_-`. All else in it is ignored, lists and start times too. MeTube gets `https://www.youtube.com/watch?v=<id>`, which the server writes itself, never the text that was sent.

**`from`, `to`:** seconds, both or neither, `from` < `to`. Only to get a piece of something too long: what a question plays is chosen in the studio. A video is cut without coding it again, so it may begin a few seconds early.

**`code`:**

| | |
|---|---|
| `link_unavailable` | private, removed, for adults, live, or refused by YouTube |
| `link_too_long` | with `"max":524`, the seconds that fit. The studio then offers `from` and `to` |
| `link_timeout` | more than 10 minutes in MeTube |
| `metube_unavailable` | no answer for a minute, or turned off |
| `file_too_large`, `unsupported_file`, `own_storage_full`, `storage_full` | as for an upload |

**Limits:** 3 under way per user, and 30 in 24 hours: 409 `too_many_links`. 2 in MeTube at once for the whole app, oldest first; one at a time of the same video. At most 15 minutes, and what the limits for uploads hold, reckoned before anything is downloaded:

| | kbit/s | with the usual limits |
|---|---|---|
| Sound, M4A | 135 | 5 min 10 s |
| Video 720p, 480p, 360p: the best that fits | 2500, 1200, 800 | 2 min 47 s, 5 min 49 s, 8 min 44 s |

## How the server uses MeTube

A row in the database from before MeTube is asked until its copy is gone, so a restart of either loses nothing. Each step looks at `GET /history` and takes the next one; none is taken from memory.

1. `POST /add` with `auto_start` false, `custom_name_prefix` `sunquizzed-<id>-`, and for sound `audio`, `m4a`, `best`, `audio_tags` `none`; for video `video`, `mp4`, `h264` and the quality. It answers when YouTube has, so allow 90 s. `"status":"error"` is `link_unavailable`.
2. Find the entry **by `custom_name_prefix`**, never by its address. None, though the answer was `ok`: someone else has the video in the queue; try again after 10 s.
3. `duration` and `live_status` there decide whether it fits. For another quality: delete it and add it again. Then `POST /start` with its `url` as id.
4. `finished`: fetch `download/<filename>`, or `audio_download/<filename>` for sound, each part of the path encoded, through the same code as an upload, with its checks and limits. The name is `title` without the prefix.
5. `POST /delete` with `where` `done` (`queue` if not finished) and `delete_files` true, only while the entry with that `url` has the prefix. Then `HEAD` on the file: if it is there, `keepsFiles`.

An unknown entry after a restart is added again, once. A deleted account's rows stay without an owner until step 5 is done.

Redirects are not followed, connecting may take 5 s, and MeTube's lists are read to at most 20 MB, a file to the limit of its kind. MeTube's answers are not trusted: a `filename` with `..`, a leading `/` or a control character is refused.

**Logged:** the account's id, the fetch's id, the video's id, sound or video, seconds, bytes and how it ended; MeTube's message, cut to 300 characters without line breaks, only when it failed. Titles are not logged. `GET /history` holds what others fetched with the same MeTube: nothing of it is logged or sent on.
