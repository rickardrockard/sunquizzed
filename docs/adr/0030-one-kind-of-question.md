# 0030: The old question types become designs after sound and video

Status: proposed 2026-12-30: the user has to agree, as it changes when. Replaces "Two kinds until dragging and typing exist" in [ADR 0028](0028-the-studio-beside-todays-types.md)

## Context

ADR 0028 converts all when dragging and typing exist. But questions with sound or video cannot be designs until the studio has those blocks.

## Decision

A milestone of its own after M12, "One kind of question":

1. **Sound and video** become blocks to look at or listen to in the studio, with the parts the game already has for them.
2. **One migration,** in one transaction, turns every old question, type and history entry into a design:

| Old | Becomes |
|---|---|
| `text`, `media` | the same blocks, a row each |
| `choice` | texts in one area, `click`, `pick` from `multiple` |
| `free-text` | a plain `field`, `accepted` as `texts` |
| `pairing` | two areas, `drag` |
| `solution`, `answer` in the history | by ask, with share and points as they were |
| a host's own type | the layout with the same id, name and maker, and the texts it had fixed |

3. **The old editor, blocks and fields are deleted,** in the same version.

**Points stay** for all but pairs, whose old maximum is divided by the number of pairs, rounded down, but at least 1.

**Running games** are dropped; the release notes say so, and to make a backup, the only way back.

**Tested** on a database filled by version 1.1 with every kind of question, type and played game.

## Alternatives

- **Convert now, and leave questions with sound and video:** both editors would remain for a few questions, and the migration be made twice.
- **Add sound and video in M12:** maps and scales would wait for it.
- **Convert when opened,** or leave the history: the old code stays for ever.

## Consequences

- Hosts see two editors for one more milestone.
- "Sant" and "Falskt" become Swedish text in converted questions, no longer translated for each player.
