# Studio

Questions with a `design` (ADR 0027, 0028), beside those in [authoring](authoring.md) and [live game](live-game.md), which hold where nothing is said here. **Being built in M12: "Map".**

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
| `file` | an own picture; sound and video are `invalid`. The server adds `width` and `height` |
| `asks` | exactly 1 |
| `asks[].blocks` | for `click` 2-12 ids of blocks |
| `pick` | `one` or `many` |
| `right` | at least 1 of `blocks` |

`pick` `one`: the player picks one, and any in `right` is right. `many`: exactly those in `right`.

Faults have pointers such as `/design/rows/1/0/blocks/0/text`. An id in `asks` that is no block, and any field, `block` or `do` not named here, is `unknown`: nothing in a design is dropped, except `width` and `height`, which the server sets.

Clients leave out empty blocks, and areas without blocks, before they send.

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

**Right.** An area: the pin is inside its outline, with no margin (user, 2026-12-30): what is drawn is what is judged, in the same files. A place: share 1 within `full`, 0 from `none`, evenly between.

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

## In a quiz

A question has either `design`, or `typeId`, `content`, `input` and `scoring`; the other is left out, also in answers. Both, or neither, is `invalid` at `/design`. A `PUT` may change one kind into the other. Paths, timing and points are the same. Files in a design count as used.

## Types

A type has either `design`, or `content`, `input` and `scoring`. All of `GET`, `POST` and `PATCH /api/question-types`, and the administrator's list, have both kinds.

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

Clients translate `questionType.<id>.name` and `questionType.<id>.texts.<block id>`. A question copied from one holds the host's language.

## Live state

`question` has `design` in place of `typeId`, `content` and `input`, without any `right`.

- **While reading,** `design` is there, and each block named in `asks` is `{"id":"b3","block":"text","hidden":true}`, with `width` and `height` for a picture. If that hides all blocks, reading is skipped.
- **`answer`** in `POST G/answers` and in the state: `{"k1":["b3"]}`: every ask, ids each once, only one with `pick` `one`; stored in the order of the design.
- **`solution`**, once closed: `{"k1":["b3"]}`.
- **`answers.counts`**, once closed: `{"k1":{"b3":11,"b4":3}}`, 0 included.
- **No rulings:** `groups` is missing.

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
