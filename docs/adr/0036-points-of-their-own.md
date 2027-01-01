# 0036: Points for each answer, or by number right

Status: accepted (user, 2027-01-01). Adds to [ADR 0029](0029-parts-points-and-clues.md)

## Context

In a question with several parts each right one gives the same. The user wants to reward who knows more, in any question: artist, title and year of a song, or a country, its capital and its flag.

## Decision

The host chooses one of three, whatever the parts are:

- **The same for each right part**, as before.
- **For each answer:** every ask has its own points.
- **By number right:** a list such as 1, 3, 5 or 1, 2, 5. It does not matter which parts are right.

The lead's choices, open to change: by number right has no minus and nothing for nearly right, as the list already says what each result gives. Neither is combined with clues, whose points would be a second scale on top. A type leaves the points out, as the next host may have another number of parts.

Scales: a falling scale and years are only ways to write and draw numbers that are stored as before. A year before Christ is a negative number, and year 0 is allowed: an error of one year is less than anyone can place by hand.

## Alternatives

- **Points for each part, also inside an ask:** 47 fields for 47 countries.
- **`min` above `max` for a falling scale:** every rule that compares them would have to know.

## Consequences

- What a question can give is no longer always the number of parts times `maxPoints`.
