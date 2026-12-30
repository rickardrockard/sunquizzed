# 0032: Links are fetched by a MeTube beside the app, and only from YouTube

Status: accepted (user, 2026-12-30)

## Context

Hosts want sound and video from a link (user). YouTube's [terms](https://www.youtube.com/static?template=terms) forbid downloading without permission. The app may be public, and MeTube has no login.

## Decision

The server asks a MeTube that the host runs, at an address from the environment. An administrator turns it on. Contract: [links](../contracts/links.md).

- **YouTube only.** The server takes the video's id out of the link and writes the address itself. So internal addresses, redirects, playlists and options cannot be sent on.
- **Length is checked before downloading:** the entry is added without starting it, which gives its length.
- **A row per fetch, and each step read from MeTube,** so that a restart needs no code of its own and MeTube's copy is always removed.
- **The file is taken whole,** and passes the checks of an upload. MeTube's cutting is only for what is over the limits.
- **M4A, and MP4 with H.264:** what ADR 0016 accepts, and iPhone and Android play.

## Tried

MeTube 2026.12.25 with own files, not with YouTube:

- Our prefix is in `/history`, also for failures and after a restart.
- A second request for a video in the queue answers `ok` and adds nothing.
- Unless MeTube has `DELETE_FILE_ON_TRASHCAN` as `ask` or `true`, `/delete` leaves the file.
- Sound and cut video came unfragmented, as our check demands.

**Believed, for the tester to try with YouTube:** H.264 is there up to 1080p, and the bit rates reckoned with hold. Another codec is refused as `unsupported_file`.

## Alternatives

- **The user downloads in MeTube and uploads the file:** no code, and it works today; but the user wants one step.
- **More sites, or any link:** each site has its own addresses and codecs, and any link makes the server ask for addresses that strangers choose. A site can be added later, as a pattern.
- **yt-dlp in the app:** breaks as YouTube changes, and makes the app itself the downloader.
- **State only in memory:** a restart leaves files in MeTube.

## Consequences

- Who runs MeTube answers for what is fetched, and must keep it off the internet.
- An older entry for the same video leaves MeTube's list.
- A new version of MeTube may break this; `version` is shown to the administrator.
