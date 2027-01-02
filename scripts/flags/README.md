# The flags

`build.sh` makes the pictures of the flags, `frontend/public/media/<uuid>.webp`, and their list, `backend/src/main/resources/flags.json` (ADR 0037, "Flags" in `docs/contracts/studio.md`). It needs Docker and takes some minutes. Run it after a change, and commit what it made. Never edit those files by hand. `frontend/tools/flags.test.mjs` checks them in CI.

## Sources

- [country-flags](https://github.com/hampusborgos/country-flags), at the commit in `build.mjs`.
- [Wikimedia Commons](https://commons.wikimedia.org), for the flags in `commons.txt`, each by the SHA-1 of its file.

`hosting/NOTICE` names them and their licences: keep it right.

## What it makes

For each country of the map's `facts.json` with `"state":true`, a lossless WebP without metadata, 1600 pixels on the longer side, in the proportions of the source. Only Nepal's is transparent.

`flags.json` is `[{"country","file","width","height"}]` by `file`. It is where the names are kept: **a name is made once and never changed or removed**, as games, copies and history hold it. The build fails if a country that has one is no state any more, or if `media/` holds a file that the list does not.

## The flag quizzes

`node scripts/flags/quizzes.mjs` makes `ready-quizzes/<continent>-flags.json` from the map's `facts.json` and `countries.json`, `flags.json` and `alike.json` ("Quizzes that come with the app" in `docs/contracts/studio.md`). It needs only Node. Run it after a change to any of them, and commit what it made: `frontend/tools/flag-quizzes.test.mjs` fails otherwise.

`alike.json` holds groups of flags that a player could mix up: no two of a group are options in one question. A change draws anew the options of the questions that it touches, which replaces the best results of practice of those quizzes.

## Change a flag

- **From country-flags:** set `COMMIT` and `SVG_TREE` in `build.mjs` (`git rev-parse <commit>:svg`).
- **From Commons:** set the address and SHA-1 in `commons.txt`. The history of the file's page has every version: a newer one fails the build, and the older one stays under `archive` in its address.

A changed flag keeps its name. Look at every picture that changed before you commit it. If a source's licence changed, change `hosting/NOTICE`.
