# 0015: The host rules once for equal answers

Status: accepted when merged (2026-12-29). Builds on [ADR 0007](0007-judging-and-speed.md)

## Context

The user decided: right or wrong, listed answers are accepted at once, the host rules on the rest, once for equal answers.

## Decision

**Equal** answers have the same key: trimmed, NFC, runs of spaces made one, without regard to case, as for nicknames. Accents and punctuation count.

**A ruling** belongs to a question and a key, not to a player, so a later equal answer gets it too. The last one counts, also against the list, as a host can have listed a mistake. The game keeps rulings in memory, passes them to `judge` as `hostShare`, and calculates the points of the question again.

**When.** The host may rule while the question is open, while it is closed and on its leaderboard, where players protest. Players learn nothing before the question closes. `advance` from `QUESTION_CLOSED` is refused while answers wait. One command takes many rulings, so "the rest are wrong" is one press, and names each answer, so that none slips in unseen.

**Where.** The host's screen is usually the big one. It never shows incoming answers while the question is open, only how many wait. The host judges on a page of its own, `/host/{pin}/answers`, made for a phone: logging in there gives the token (ADR 0010), and a host may have several connections. Once closed, the big screen can open the same list.

**History** gets answer, share and points as they ended. Without a ruling, because the host ended the game or left, the answer is kept without share, for 0 points.

## Alternatives

- **Judging only after closing,** on the big screen, is simplest, but everyone waits while the host reads.
- **A ruling per player** repeats the same work, and can treat equal answers differently.
- **Unjudged answers count as wrong when the host goes on:** one hasty press costs points that cannot be given back.
- **Tolerating spelling mistakes** makes "at once" a guess. The host can accept them.

## Consequences

- A ruling while the question is open reaches only the host.
- If the host is gone, the game stays on the closed question until it is removed.
- Games without a host can only use questions with listed answers.
- No changes once the next question has opened.
