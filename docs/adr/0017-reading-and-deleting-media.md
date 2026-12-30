# 0017: A random name opens a file, and its question keeps it

Status: accepted when merged (2026-12-29)

## Context

Guests must see a file, not before its question. `<img>` and `<video>` send no `Game-Token`, and tokens never go in addresses.

## Decision

**Reading.** Whoever knows a file's name may read it. The server makes the name from 122 random bits, and players first get it with the question, when its reading begins.

**Playing.** `quiz.playback` is `host` (default) or `players`. Everyone fetches images at once. With `host`, the host's screen starts sound and video, and a player's device fetches them only when the player presses play. With `players`, each device offers a play button and the host's screen starts nothing.

With 200 players on a 100 Mbit/s uplink, fetching an image of 139 kB took 2.3 s and answers stayed at 2 ms; with one of 1.3 MB most fetches were unfinished at closing, and an answer took 0.3 s. So the server keeps images under 300 kB, about 5 s for 200 players, and phones never fetch video by themselves.

**Deleting.** Nothing goes for its age or disuse: a file never used, or replaced in a question, stays until its owner deletes it, which one in use by a question or running game cannot be. `media_use` links questions to files.

Deleting a question or quiz marks the files that only it used; deleting the account marks all. A marked file goes within a minute, or when the running game holding it has ended, also by a restart. Files left without a row by a crash are removed. A full space removes nothing.

**History** does not hold files: it says that the picture is gone.

## Alternatives

- **A cookie per game, or signed addresses,** can be withdrawn, but need the backend for every file.
- **Fetching with the token** delays video to its last byte.
- **History that keeps files** frees nothing.

## Consequences

- An address that is passed on works until the file goes.
- A deleted question's picture disappears from the history of earlier games.
- Unused files take space until deleted, so the list shows which they are.
- 200 phones cannot fetch an 11 MB video over 100 Mbit/s: `players` is for small groups.
- In M8, removing a marked file asks all replicas about running games.
