# 0006: Every question refers to a stored question type

Status: accepted when merged (2026-12-27). Supersedes the versioned definitions of ADR 0002, and all but "Conflicts" and "OpenAPI" of ADR 0005.

## Context

The user decided that every combination of blocks is stored with a generated id, shared by default, and that every question refers to one. Stored JSON must survive incompatible changes.

## Decision

**Types.** `question_type` has a generated id, a name and `blocks` (`jsonb`): content blocks in order, an input and a scoring block, with their settings. Flyway inserts multiple choice and true/false with fixed ids. A type's blocks never change: editing one stores a new type. A foreign key stops deletion of a type in use. So a question cannot be altered through its type.

**Questions.** `question` has columns for quiz, position, type, time limit and points, and `block_values` (`jsonb`): the host's values, with content in the order of the type's blocks. Limits belong to the block's code.

**Versions.** Rows in both tables have a `format` number, with `CHECK (format = 1)`. An incompatible change is one Flyway migration that converts both tables, raises `format` and replaces the checks. It fails if a row is missed, and the database then refuses writes in the old format. Only the current format is read. A conversion must not change how a question works: new behaviour is a new setting, off in old types, or a new block name.

We tried this on PostgreSQL 18.7. Changing positions in the same transaction fails, because their constraint is deferred.

## Alternatives

- **Copying the blocks into each question** needs no lookup, but the user wants a reference.
- **Versions under one type id** need a second key in every reference.
- **Keeping old formats** burdens every reader.
- **Repeating block names in the values** can contradict the type.

## Consequences

- Reading a question needs its type; only the server checks that they fit.
- In M6 types become many. The list then needs search and pages, and each quiz must bring the types it uses. Hiding a type needs a column.
- Two hosts may store equal types. M6 can offer the existing one: `jsonb` equality ignores key order.
- A private type would be an owner and a visibility column on `question_type`, checked when listing and choosing.
- A page loaded before a conversion may be refused until reloaded.
