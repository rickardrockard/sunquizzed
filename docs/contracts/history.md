# A hosted game, question by question

`GET /api/results/hosted/{gameId}` has, beside the players, `questions`: the closed ones, in order, made when the game is opened from what each player's row holds. Only the host of the game is answered.

[Info pages](pages.md) are not stored, and not counted in `number`.

- `number`, `design` and `solution`, as for a player. The solution of typed text also holds what was right in the game, so what the host accepted.
- `players`: those who were in the question and whose share is stored. `right`: how many of them had a share of 1. Of a question with several parts, `share` stands in its place: their average share.
- `counts`: by ask and block or mark, how many chose it, for the asks that are counted on the host's screen.

What is not stored is left out, not 0: without the answers, as after an account is deleted, its player is not counted; an answer that was never judged is in `counts` alone.
