# 0029: Several parts, clues and lists in a question

Status: proposed 2026-12-30, rules in **bold** decided by the user. Adds to [ADR 0027](0027-questions-of-areas-and-blocks.md) and changes its "with several asks, all must be right"

## Context

The user wants many things to do in one question, and clues that cost points, with any kind of answer and with 1000 points or 1.

## Decision

**A part** is what is judged by itself: a click, a pin, a typed answer, or each thing that is named, placed or dragged. One part: as before. More: the host sets **points for each right, wrong and missed one**, **never below 0 in all**, **without a speed bonus**. **What is filled in is sent when time runs out:** the server keeps a draft, which also survives a reload.

**Partly right** is rounded down: with 1 point an answer is right or not, and the studio then asks for one distance. One rule serves map, scale and numbers.

**Clues** are blocks and layers with a `step`. **All get them at the same time, and the first answer is final.** Points follow the step, as numbers; time is for each step. What is to come never leaves the server.

**Typing** is free text, which the host judges, a number, or a choice from a list, which the app judges.

**Naming** takes what is marked on the map as right. A set is **stored as a rule** (countries in Africa, without small island countries) and expanded when a game starts. **Countries on two continents are the host's choice.**

**Ready-made quizzes** are files in the app, of ordinary designs. Changing one makes a copy, which no new version touches.

## Alternatives

- **The least right part decides,** as in ADR 0027: one wrong country of 46 would give nothing.
- **Both step and speed:** hard to explain, and a quick guess would beat a thought.
- **The phone sends all as time runs out,** without drafts: a sleeping phone loses everything.
- **A list of areas, not a rule:** "without islands" cannot be changed afterwards.
- **Ready-made quizzes in each host's list:** old copies stay for ever.

## Consequences

- An id that marks an area or place tells its name to one who looks inside the browser.
- Pairs give points for each, without a speed bonus.
