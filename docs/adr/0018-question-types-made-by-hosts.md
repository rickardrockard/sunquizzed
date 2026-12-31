# 0018: Question types made by hosts

Status: accepted (user, 2026-12-30), to be changed: see `docs/backlog.md`. Partly superseded by 0024. Builds on [ADR 0006](0006-question-types-by-id.md)

## Context

Hosts make types, shared by all: tens, not thousands.

## Decision

**What a host combines:** the question text, 0-3 files after it, one input, and that input's settings. For `choice` those are whether several may be picked, and options that every question of the type then has. Scoring follows from the input, as each has one that fits. Anything else is refused.

**Name:** one text, as the host writes it. Built-in types stay translated by the app. Under any name the app lists the blocks in the reader's language.

**Equal types:** the same blocks and settings are the same type. Making one again gives the existing one with its name; a unique index on `md5(blocks::text)` ensures it.

**Reuse:** `GET /api/question-types` gives all types, hidden ones too, as quizzes may use those. No search or pages yet.

**Changes:** only the maker may rename a type or hide it from the choices; both can be undone. Quizzes that use it go on as before. Types can be deleted (M16-06). Making a hidden one again shows it, under the new name and maker.

**A deleted account** leaves its types, without a maker: others use them.

**Storage:** `question_type` gets `owner_id` (null for built-in types; `ON DELETE SET NULL`) and `hidden`. No stored JSON changes, and `format` stays.

We tried the index on PostgreSQL 18.7: another key order is found equal. A plain unique index on `blocks` refuses values over 2704 bytes.

## Alternatives

- **Every sensible combination as a built-in type** needs no new screen, but hosts could not have their own fixed options.
- **A name per language** makes hosts write one that few read. A second column can be added later.
- **Deleting unused types** is tidier, but may meet a question being saved.
- **Free order of blocks** makes no difference: screens put files under the text.
- **Sending the scoring block** can come as an optional field, once an input has two.

## Consequences

- Nobody can rename or hide a type without a maker, except in the database.
- Clues need several texts, and maps a choice of scoring. Both only loosen these rules.
- With several hundred types, the list needs search. Before going online, making types needs a rate limit (M7).
