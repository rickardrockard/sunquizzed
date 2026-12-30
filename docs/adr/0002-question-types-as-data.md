# 0002: Question types are data built from blocks

Status: accepted (user, 2026-12-26). [ADR 0006](0006-question-types-by-id.md) replaces versioned definitions with types that have ids and never change, and one stimulus with a list of content blocks. The rest stands.

## Context

Hosts must be able to define new question types. Running code written by hosts would need sandboxing. Templates alone would be too limited.

## Decision

A question type is a stored, versioned definition that combines:

- a stimulus: text, image, video or audio
- an answer input: choices, text, number, ordering, and more over time
- a scoring rule: how an answer is judged, with its parameters

Hosts combine blocks in the UI. Developers add new blocks. The built-in types use the same mechanism from M2, before the UI for custom types exists (M6).

## Consequences

- No host code is executed, and new types need no deployment.
- A type needing a block that does not exist requires a developer.
- Definitions are validated by the server, and changing a type must not alter existing quizzes.
