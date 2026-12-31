# Questions for the user

Nothing here blocks work until its milestone: agents use the assumption meanwhile. When a question is answered, the lead records the decision where it belongs (roadmap, architecture or an ADR) and deletes the question.

## Q1: Shall anyone with the link play a shared quiz, or only those with an account?

- Needed by: M14, sharing by a link

Recommended and assumed: anyone, with a nickname, as in a live game. Friends then need no account. But strangers who get the link can write names on the scoreboard, and a guest can play again in another browser. The host can remove names and close the link.

## Q2: Shall the app remember each practice, or only the best result?

- Needed by: M14, practice

Recommended and assumed: only the best. What is not stored from the start cannot be found later, such as "the countries you most often miss" or a curve over time. That can be added, but then begins empty.

## Q3: Shall a new password from the administrator also remove the link to Google?

- Needed by: M15, login with Google

Recommended and assumed: yes. A stranger who got into an account could have linked a Google account of their own, and would otherwise still get in. Whoever used Google must then link it again. No would spare them that.

## Q4: Shall the app ask Google for a name and email address?

- Needed by: M15, login with Google

Recommended and assumed: no, only for the number that Google has for the user. Less is stored, and nobody can take over an account by its address. The administrator then sees a chosen user name only, unless the invite had an address.

## Q5: Does the text about what is stored say what whoever hosts wants to promise?

- Needed by: M15, the manual

The draft is `privacy` in `docs/contracts/help.md`. It names nobody: "whoever runs this installation". Recommended: read it before it is published, and say whether a contact address shall be shown, set by a variable. Assumed: none.
