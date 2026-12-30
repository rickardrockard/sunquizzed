# 0028: The studio starts beside today's types

Status: proposed (2026-12-30). Introduces [ADR 0027](0027-questions-of-areas-and-blocks.md)

## Context

M11 only has clicking, so free text and pairs cannot become designs yet. Quizzes must keep working, and ADR 0006 allows one stored format.

## Decision

**Two kinds until dragging and typing exist.** Old questions keep their type, editor and code. A new question to click on is made in the studio, whose suggestions replace the built-in choice types in the list; hosts' own types stay. The milestone with dragging and typing converts types, questions, history and saved games in one migration, and deletes the old blocks.

**Stored:** `question` gets `design` (`jsonb`), with `format` 2; `block_values` is then null, and `type_id` only names the type it began from, or null. A type can hold a `design` instead of `blocks`. Checks demand exactly one of the two.

**A type is saved only when the host asks,** with a name. The host ticks the texts that follow; pictures and what is right never do, as types are shared.

**In a game,** `LiveQuestion` holds either kind. `question.design` replaces `content` and `input`; `solution` is `{"<ask id>": right}`, `counts` `{"<ask id>":{"<block id>":11}}`. `Asks`, beside the old blocks in the module `questiontype`, checks, judges and counts. Timing, points, steps, rulings and connections stay.

**History and saved games** store the design as played and the answer by ask.

**M11 builds:** rows and areas, `text` and pictures in `media`, one `click` ask of 2-12 blocks, `pick`, preview, types. At most 8 areas and 30 blocks. The server refuses other names.

**M11 must already have,** so that nothing is converted later:

- ids on areas (places to drag to) and asks, and answers by ask
- `asks` as a list, though of one
- hidden blocks
- registries by `block` and by `do`; the preview uses the game's own components
- unknown fields refused inside `design`, so that a later one is never lost unseen

## Alternatives

- **Convert all in M11:** needs dragging and typing first, so the user would wait longer for something to try.
- **Read old rows as designs, for good:** every reader then knows both.

## Consequences

- Two editors for one milestone.
- A downgrade past the first saved design needs a backup.
- Contracts and `docs/architecture.md` change with the code, once this is accepted.
