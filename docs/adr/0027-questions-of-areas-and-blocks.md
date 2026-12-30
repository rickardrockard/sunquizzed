# 0027: A question is areas, blocks and asks

Status: proposed (2026-12-30). Would supersede ADR 0002, 0006 and 0018 in the studio; [ADR 0028](0028-the-studio-beside-todays-types.md) introduces it

## Context

The host designs the question; we build general parts (`docs/backlog.md`). Today a type is content, then one input whose kind decides the scoring.

## Decision

A question holds one `design`:

- **`rows`**, top to bottom, each of 1-3 **areas** side by side. An area has an `id` and `blocks`, and no role.
- **Blocks** have an `id` and a `block`: `text`, `media`, later `field` (to type in) and `map`.
- **`asks`**: what the player does with which blocks, and what is `right`. `do` is `click`; later `drag`, `type` and `pin`. Code is written per block and per `do`, never per kind of question.

Seven questions as data: `docs/examples/studio/`.

**Right:** `click` with `pick` `one` takes any block in `right`; with `many`, exactly those. `drag` needs every block in its place, `fit` being how many a place holds. `type` takes listed texts, and the host rules on others (ADR 0015). `pin` takes a country, or falls with distance. With several asks, all must be right.

**An answer** is `{"<ask id>": ...}`.

**Secrets:** the server removes every `right` until the question closes, and sends a block that is not shown yet as `{"id","block","hidden":true}`, keeping its room: during reading time those to answer with, later also clues (`from` is the step that shows a block).

**The app fits areas to the screen:** a phone stacks them in order. Hosts set no sizes or colours.

**In the studio** a switch makes a whole area answerable, though `asks` names blocks: a switch per block is more to read, and another area does the same.

**A type is a design to start from.** The question gets a copy, free to change.

## Alternatives

- **More input blocks in today's model,** is least work now, but builds kinds one by one, which the user rejected.
- **A type with gaps that questions fill,** as today: the host must tell type from question, and a varying number of answers needs repeated gaps.
- **Free placing,** as on a slide, does not fit a phone.

## Consequences

- A question no longer shows that it follows its type.
- "Sant" and "Falskt" in a new question are the host's text, not translated for each player.
- Ids are random: players see them.
