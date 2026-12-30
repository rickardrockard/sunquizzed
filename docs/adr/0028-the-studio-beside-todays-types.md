# 0028: The studio starts beside today's types

Status: accepted (user, 2026-12-30). Introduces [ADR 0027](0027-questions-of-areas-and-blocks.md)

## Context

M11 only has clicking, so free text and pairs cannot become designs yet. Quizzes must keep working.

## Decision

**Two kinds until dragging and typing exist.** Old questions keep their type, editor and code. New questions to click on are made in the studio: its built-in types replace those for choices, except the ones with media, which stay until the studio has sound and video. Hosts' own types stay. The milestone with dragging and typing converts all in one migration and deletes the old blocks.

**Stored:** `question` gets `design`, with `format` 2, and then neither type nor values. A type has `design` or `blocks`.

**New layouts are shared** (user): when a question with a new layout is saved, a switch, on by default, also makes a type, with a name the host can change. It holds the layout, and only the texts that the host ticks: never pictures or what is right, as players who host could read them beforehand. The server refuses those two; the studio leaves out the texts.

**Equal layouts** are stored once. The number of answers does not count: otherwise each number would be a type. A hidden type counts as existing, so that saving never shows it again by itself.

**In a game** the design replaces content and input, beside today's fields (`docs/contracts/studio.md`). `Asks` checks, judges and counts. Timing, points, steps and connections stay. History and saved games store the design as played.

**Ready for later parts,** so that nothing is converted: ids on areas and asks, `asks` as a list, answers by ask, hidden blocks, registries by `block` and `do`, and unknown names refused, so that none is lost unseen.

**Preview:** the game's own component, sized by its box and not the window.

## Alternatives

- **Convert all in M11** needs dragging and typing first: a longer wait for something to try.
- **Read old rows as designs, for good:** every reader then knows both.
- **Types only on request** keeps the list short, but the user expects few players at first, and wants sharing.
- **Sharing inside the saving of a question** ties the two together: a full list of types would stop the question.

## Consequences

- Two editors for one milestone.
- A downgrade past the first saved design needs a backup.
