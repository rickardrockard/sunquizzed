# 0019: Pairing two lists

Status: accepted when merged (2026-12-29). Builds on [ADR 0007](0007-judging-and-speed.md)

## Context

Players pair items by dragging, on any device. Assumed: points only when all is right.

## Decision

**Blocks.** Input `pairing` holds `left` and `right`, equally long; scoring `pair-match` holds `pairs`, from each left id to a right one. An answer has the same shape and must be complete. The share is 1 if they are equal, else 0.

**No leak.** Clients give items random ids, and the server stores `right` sorted by id. So neither ids nor order tell the pairs, and all screens show the same order. It may start as the right one, which is fine (user, 2026-12-29).

**Limits:** 2-6 pairs of 1-60 characters. Equal texts in one list are refused: players could not tell them apart.

**On the player's screen** the left column stands still, and the right one starts in the given order, a full answer that can be sent. Dragging an item onto another swaps them. So does pressing both in turn, by finger, mouse or keyboard.

**On the host's screen** are both columns. Once closed, the right one stands in the right order, with how many players had each pair. The player's result and the history show the right pairs, and the player's own where wrong.

**Our own dragging,** about 100 lines on Pointer Events, no library.

## Tried

A prototype: Chromium 161, Firefox 162 and WebKit 27.2, in Playwright. Mouse, press and keyboard worked in all, a dragging finger only in Chromium, which can imitate it. No real phone was tried.

- **Swapping** six pairs on a simplified page of 360x640 scrolls 0 px, or 338 with long texts. Empty slots with a tray below need 167 and 652, and lose the keyboard's focus.
- **The Angular CDK** adds 67 kB; the first download has 528 of 550. It scrolled a long list poorly while dragging, and [describes no keyboard use](https://angular.dev/guide/drag-drop).
- **`touch-action: none`** lets right items be dragged at once. The page scrolls by the left column.

## Alternatives

- **HTML drag and drop** is made for the mouse.
- **Shuffling in each game** also hides the order, but changes the game module.

## Consequences

- Groups, items without a partner, and points per pair need new settings or blocks.
- Items hold an object, so pictures can be added.
