# 0033: Parts of a sound or video belong to the question, and are played from the whole file

Status: accepted (user, 2026-12-30)

## Context

The user wants to play parts of a song after each other, and parts as clues: a hard one first, the chorus last, for fewer and fewer points.

## Decision

- **`parts` in the block,** a list of from and to, for any file; each may have a clue's `step`. The file is not changed.
- **The browser plays them** by seeking.
- **The server knows the times,** so it hides coming parts, and gives each clue the time that its parts take.
- **Phones do not get the file** while the big screen plays its parts.

## Tried

Chromium, 240 s at 8 Mbit/s, starting at 0, 62.5 and 200 s:

| | Off at the start | Stopped after `to` | Started in | Fetched |
|---|---|---|---|---|
| M4A | 0.03 s | 0.01 s | 0.2 s | all 3.9 MB |
| MP4 | 0.03 s | 0.01 s | 0.2-0.6 s | 14 of 34 MB |
| MP3 with an index | up to 0.6 s | 0.02 s | 0.4 s | all |
| MP3 without | up to 4 s | 0.02 s | 0.4 s | all |

So a phone fetches a whole sound, at most 5 MB, whatever parts are played. iPhone is not tried: [it plays sound only after a press](https://webkit.org/blog/6784/new-video-policies-for-ios/), so on phones each new clue has a button.

## Alternatives

- **Cutting on the server** hides the rest of the file, but needs ffmpeg, which ADR 0016 refused, or an own writer of MP4 and MP3.
- **Cutting in the studio's browser** codes again, slowly on phones.
- **A file for each part,** cut by the host: possible today, and exact in what it hides.
- **`#t=10,20` in the address:** one part only.

## Consequences

- With the playing on phones, someone who looks inside the browser can hear the whole file. The studio says so.
- An MP3 may start a little wrong in another browser. The studio says so for MP3.
