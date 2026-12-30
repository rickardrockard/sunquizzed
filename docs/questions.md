# Questions for the user

Nothing here blocks work until its milestone: agents use the assumption meanwhile. When a question is answered, the lead records the decision where it belongs (roadmap, architecture or an ADR) and deletes the question.

## Q1: Is the prototype the studio you meant?

- Needed by: M11
- Recommended: yes, build it. A host puts areas in order or side by side, adds texts and pictures, switches on "the players answer here" and marks what is right (ADR 0027).
- Assumption meanwhile: nothing is built.

## Q2: May a question be a copy of its type?

- Needed by: M11
- You decided earlier that every combination is stored as a shared type, which every question refers to (ADR 0006). In the studio every question can look different, so the list of types would fill with others' single questions.
- Recommended: yes. A type is saved only when the host asks, with a name, and a question that began from it can then be changed freely. No quiz changes when a type does, as today.
- Assumption meanwhile: yes.

## Q3: Is a map without streets enough to come with the app?

- Needed by: the milestone with maps
- 45 MB gives the world with countries, regions and towns. Streets in all the world take over 100 GB. Street views as on openguessr.com belong to another service.
- Recommended: yes, include the 45 MB, and hosts use own photos for "where are you?".
- Assumption meanwhile: yes.
