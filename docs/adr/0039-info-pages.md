# 0039: An info page is a question without asks, taken apart when played

Status: proposed (2027-01-02). The user has approved what pages do

## Context

A host wants pages between questions that show something and ask nothing. They have a place in the order, but must not count in "Question 3 of 10", answers, points, results, history, practice, shared quizzes and the lists.

## Decision

**Stored** as a question whose design has an empty `asks`, which was refused before. Adding, ordering, files, sizes and the studio's blocks work as they are, without a migration.

**Played** apart. `QuizCopies`, which makes every copy that is played, shared or practised, puts pages in a list of their own, each with how many questions come before it. Everything that counts goes on counting `questions`.

**A state of its own, `PAGE`,** keeps the number of the latest question and has one for the page. No question is current, so nothing can be answered, closed or ruled on.

Contract: [info pages](../contracts/pages.md).

## Alternatives

- **One list also when played,** with pages skipped by each who counts, in `game`, `result`, `share`, `practice` and their screens. Each place missed is a wrong number, also in the stored history.
- **A page as an open question without answers,** in today's states: no new state, but it closes, has a result of 0 points, and a leaderboard after it.
- **A table or field of its own for pages:** the order is then in two places, and files, sizes, copies and conflicts are written twice.
- **Belonging to the question after it:** moves along with it, but nothing can stand last, and several need a list in the question.
- **A column that says which are pages,** for the list of quizzes: counting by the JSON took 0.18 s for 200 quizzes of 100 questions of 19 kB, the most that an account can have (PostgreSQL 18.7). Not needed.

## Consequences

- Code that is given a copy and forgets pages leaves them out, which is the harmless fault.
- Two numbers say where a game is during a page: the question's and the page's.
- A place in the quiz and a question's number are no longer the same; the quiz's page must tell them apart.
- A tab from before the upgrade cannot show a page in a live game until it is loaded anew.
