# Questions for the user

Nothing here blocks work until its milestone: agents use the assumption meanwhile. When a question is answered, the lead records the decision where it belongs (roadmap, architecture or an ADR) and deletes the question.

## Q5: Does the text about what is stored say what whoever hosts wants to promise?

- Needed by: M15, the manual

The draft is `privacy` in `docs/contracts/help.md`. It names nobody: "whoever runs this installation". Recommended: read it before it is published, and say whether a contact address shall be shown, set by a variable. Assumed: none.

## Q6: Shall one question hold several groups of answers to choose from?

- Needed by: M17, points of their own

Today a question can mix text fields, maps, scales and things to drag, but the studio makes one group of all answers to click on. So "which country, which capital, which flag", each with its own options, cannot be made; typing two of them and clicking on the flag can. Recommended: yes, as a task of its own in M17. Assumed: not built.

## Q7: Flags of all countries in the app: how, and when?

- Needed by: M17 or the milestone after

The user asked for it on 2027-01-01, for flag questions and a flag quiz. Recommended, as a part of M17 after M17-03:

- The flags of the map's 197 countries come with the app. In the studio, "Flagga" beside a picture finds one by the country's name, in any question: to look at, click on, drag or place. No upload, and no space used.
- The address of a flag never tells its country, as `SE.svg` would.
- Ready-made quizzes "Flags of Europe" and so on, one for each continent: a flag and four countries to choose from.
- Source: a collection in the public domain (`hjnilsson/country-flags`) or under MIT (`flag-icons` 7.10.0). To check first: that recent changes of flags are in it, and whether it has the right proportions, as a flag squeezed to 4:3 is wrong.

Assumed: not built.
