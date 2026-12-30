# Questions for the user

Nothing here blocks work until its milestone: agents use the assumption meanwhile. When a question is answered, the lead records the decision where it belongs (roadmap, architecture or an ADR) and deletes the question.

## Q1: Does a user who is administrator give the password again?

- Needed by: users as administrators (`docs/backlog.md`)

Recommended: yes, the own password when opening the administrator's page, at most each 12 hours, as that page opens everyone's data and a host's login lasts long. The other way: straight in.

## Q2: Who may make others administrators?

- Needed by: the same

Recommended: only the first administrator, so that a stolen login cannot make more.
