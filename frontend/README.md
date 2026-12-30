# Frontend

Angular application. All commands run in a container, from this directory:

```sh
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app \
  -v "$PWD/../backend/src/main/resources":/backend/src/main/resources:ro \
  node:26.15.1-trixie-slim sh -c 'npm ci && npm run build && npm run lint && npm test'
```

`npx prettier --write .` in the same image fixes formatting. The second mount is for the test that opens
every start of the studio, which reads the server's built-in types and ready-made quizzes.

## Image

```sh
docker build -t sunquizzed-frontend .
docker run --rm -p 8080:8080 -e BACKEND_URL=http://backend:8080 --network <network> sunquizzed-frontend
```

It listens on port 8080, forwards `/api` to `BACKEND_URL` and Keycloak's login pages under `/auth` to `KEYCLOAK_URL`, and writes only to `/tmp`. Its `Content-Security-Policy` lets the app's pages load from their own address only: no inline script, and no file from elsewhere. It refuses to start unless both are `http://` or `https://`, a host and optionally a port, with no path or trailing slash. nginx ignores DNS search domains, so the host must be a full DNS name, a Compose service or an IP address.

It accepts only the host names in [the main README](../README.md#host-names), with `PUBLIC_URL` adding one. It tells the backend the client's address, and the host, port and scheme that the client used. `TRUSTED_PROXY`, an IP address or range, is the only source whose `X-Forwarded-For` and `X-Forwarded-Proto` it believes; it is empty by default. See [the main README](../README.md#behind-an-https-proxy).

## Themes

A theme is one stylesheet that gives the design's CSS variables their values. The default is `src/theme/calm.css`; its comments say what each variable is for, and every colour has a light and a dark value.

Components use the variables, never a colour, font, corner or shadow of their own:

```css
.card {
  background: var(--color-surface);
  color: var(--color-ink);
  border-radius: var(--radius-large);
  padding: var(--space-5);
}
```

`npm run lint` enforces this (`tools/check-theme.mjs`):

- Colours and fonts are set in stylesheets only (CSS files and a component's `styles`), and come from theme variables. So do corners and shadows.
- Inline styles and style bindings set sizes and positions, nothing else. To change a colour from code, set a class or an attribute and style it.
- A variable read without a fallback is set by the theme or in the same file.

Styles set from code, such as `element.style.color`, are not checked: do not write them. `@import` of another service and a `styleUrl` that is not a `.css` file are refused too.

Keep state visible without colour: an icon or a word as well. Text needs a contrast of 4.5:1 and the edge of a control (`--color-edge`) 3:1. Touch targets are at least 44 px; `--size-target` is 48.

Icons are symbols in `public/icons.svg`, drawn in the colour of the text, except the logo, which has its own: `<app-icon name="check" />`. The file is built into the app, so that an icon can appear while offline.

Fonts are in `src/theme/fonts/`; their licences are shipped under `licenses/`. Load nothing from another service.

Keycloak's login pages have a copy of `src/theme/` and of the icon, in `keycloak/themes/sunquizzed/login/resources/`: copy them again after a change, or CI fails. Their rules are in `css/sunquizzed.css` there, which follows `src/styles.css`.

### Add a theme

Make a file beside `calm.css` that sets the variables under `:root[data-theme='<name>']`, add it to `styles` in `angular.json` after `calm.css`, and set `data-theme` on `<html>`. What it leaves out keeps the default's value. A theme that is only light or only dark sets `color-scheme` to match, so that the browser draws its controls to fit. A theme with its own fonts brings its `@font-face` rules. No component changes; `src/app/ui/answer-mark.spec.ts` shows that. There is no theme picker.

### Mock-ups

`design/` holds static pages that show how the screens should look, built on the theme. They are not part of the app. Serve this directory, for example with `python3 -m http.server`, and open `/design/mockups/index.html`. `design/*.css` is what to start from when building a screen.

## Shared parts

| Part                                                                                                                                                     | Where                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who is logged in, and logging out                                                                                                                        | `Accounts`, `src/app/account/accounts.ts`; a link to the login is `<a appLogin>`, `login-link.ts`; in place of what needs a login, `app-login-prompt` |
| Page with a top bar, the content and a bottom bar with the status                                                                                        | `app-shell`, `src/app/ui/shell.ts`; put a status in `shellStatus`, never in a region of your own                                                      |
| Icon                                                                                                                                                     | `app-icon`, `src/app/ui/icon.ts`                                                                                                                      |
| Answer letter A to L                                                                                                                                     | `app-answer-mark`, `src/app/ui/answer-mark.ts`                                                                                                        |
| Could not be fetched, with "Try again"                                                                                                                   | `app-load-error`, `src/app/api/load-error.ts`                                                                                                         |
| `.button` (`.primary`, `.quiet`, `.wide`, `.square`, `.big`), `.field`, `.input` (`.code`), `.check`, `.field-error`                                     | `src/styles.css`                                                                                                                                      |
| `.card`, `.banner` (`.error`, `.good`), `.verdict` (`.right`, `.wrong`, `.calm`), `.number`, `.skeleton`, `.hero`, `.stack` (`.tight`, `.loose`), `.row` | `src/styles.css`                                                                                                                                      |
| Page of one column for a phone, and the host's large screen                                                                                              | `.phone` (`.middle`, `.foot`) and `.stage`, `src/styles.css`                                                                                          |
| Modal dialog                                                                                                                                             | `app-dialog`, `src/app/ui/dialog.ts`                                                                                                                  |
| "Connection lost", for a page of a live game                                                                                                             | `app-connection-status`, `src/app/game/connection-status.ts`                                                                                          |
| State of the game a page takes part in                                                                                                                   | `GameSession`, `src/app/game/game-session.ts`; provide it in the page's component                                                                     |
| Commands of a live game, and the kept tokens                                                                                                             | `GameApi` and `GameTokens` in `src/app/game/`                                                                                                         |

A button in `shellFoot` whose text is in `<span class="shortens">`, after an icon, is only the icon on a narrow screen with large text.

A button that cannot be used gets `aria-disabled="true"`, not `disabled`.

## Accounts

The login is Keycloak's, so a link to it loads a page. Where something is being written, it opens in a new tab (`[newTab]="true"`), which ends at `/login/done`. A page learns that a login is needed from `login_required`. What the server says of the account comes after the page is drawn: put it below what can be pressed. A page that shows what one user owns goes inside `app-account-guard`, which hides it, without losing what is typed, when the tab comes back and someone else is logged in, or nobody. A logout forgets the game tokens before it is sent, and puts them back only if the server refuses and still names the same user. It also voids the join draft of every tab.

`/invite` and `/request-invite` are in `src/app/invite/`. An invite's token goes into `POST /api/invite` and nowhere else: the page takes it out of the address and keeps it in the history entry's state, for a reload.

`/admin` (`src/app/admin/`) has a login of its own, and no page links to it. Its English texts and its error codes are there, out of the first load. A row that was approved, refused, cancelled or deleted keeps its place until the lists are asked for anew, and what arrives late has its room from the start. So does a deleted quiz or file in the dialog of a user. That dialog, and one that shows a new password or link, holds Escape back (`keepOpen` of `app-dialog`); while a change is under way, nothing in the user's dialog may take away what will show its answer. An invite link is built by `joinAddress` and, like a temporary password, shown once, by `app-invite-link-dialog` in `src/app/invite/`, which `/account` uses too for a user's own invites.

## First download

A player's phone waits for it, so the build fails above the limit in `angular.json`. What players do not need goes in a lazy page. Lazy pages are fetched ahead of time, but not on the start and player pages (`src/app/preload.ts`): nothing a player sees during a game may be lazy. The one exception is `DesignView`, too large for the limit: the player's page fetches it as soon as it opens (`game/design/design-slot.ts`).

## Live game

`/play/:pin` is a player's page, on any device (`src/app/play/`), `/host/:pin` the host's screen (`src/app/host/`). `GameSession` holds what the server last sent; a page shows the screen that the state says, and only what is being chosen or sent is its own. `AnswerSender` sends an answer until the server has said yes or no. A browser that has a token for a game follows it and never joins a second time. Unit tests answer for the server with `src/app/testing/live-server.ts`.

Free text answers are ruled on in `JudgingList` (`src/app/host/judging-list.ts`), on the page `/host/:pin/answers` and in a dialog of the host's screen; it can stand wherever a `GameSession` of the host is provided. Its rows never move.

While a question is read (`QUESTION_READING`) there is nothing to answer or to go on with, and what comes with the options has its room kept, unseen. A bar that fills (`app-timeline` with `filling`) shows how long is left. Options that have just appeared take no press, without looking any different (`GLANCE` in `game/settle.ts`): a browser test waits that long before it answers.

On the host's screen the options grow into the free height, and give it up again step by step where the screen would scroll (`fit()` in `choice-board.ts`). What closing adds, the "Correct answer" line and the counts, has its room from the start, so that no box moves. Check changes there at 1280x720 and 1366x625, with long questions and six long options, in both languages.

On play screens, what appears by itself must not move what is about to be pressed: a phone's messages are in the bar below the question, and the host's button keeps its place and takes no press for a moment on a new screen. Nor do a phone's options when one question replaces another (`game/settle.ts`), and a press answers the question it was made on. A touch gives no warning, so on a touch screen the host's player list never moves by itself; in the dialog during a game no row moves or goes while it is open.

How a question is shown and answered is chosen by the block names in it, in `src/app/game/blocks/registry.ts`, which says what a new block needs.

A file of a question is not in its heading: `app-question-media` shows them under it. For a single file there are `app-media-image` (`file`, `width`, `height`) and `app-media-player` (sound or video by the extension; nothing is fetched before it is played), both as high as `--media-height` at most, a picture also no larger than its own pixels where `--media-enlarge` is `0px`, in `game/blocks/`. Several files share that height side by side, sounds below; the page that fills the free height also sets `--media-fill: 1`, and `--media-floor`, the least they get. Of sound and video only the first starts by itself.

A question with a `design` is shown by `app-design-view` (`src/app/game/design/`) on every screen; `registry.ts` there lists each `block` and `do`. It takes its size from its box: give the big screen's one a height.

## Question editors

Editors and summaries are chosen by the block names in the question's type, in `src/app/quizzes/blocks/registry.ts`, never by the type's id or name; `block.ts` there says what a new block needs. A question has one editor for each content block and one for its input, which also edits the scoring values. One with a block the registry does not know can be moved and deleted, not edited.

An uploaded file is a content block like the others (`blocks/media-content.ts`), shown by `media/media-preview.ts`. The uploads under way, one for each file of the question, belong to the editor (`media/upload.ts`), so that a change of type does not stop them, and a save waits for them. Pictures become JPEG in the browser first (`media/pictures.ts`). `/files` lists the user's files. `ng serve` has no `/media/`: use the Compose stack.

A question with a design has none of this: it is made and changed in the studio, `src/app/quizzes/studio/`.

Hosts make types in `src/app/quizzes/types/`. A type with a `questionType.<id>.name` text counts as built in.

A type's name and its fixed options are shown from the `questionType.<id>.name` and `questionType.<id>.options.<option id>` texts, and otherwise as the server stores them.

## Texts

Every visible text is a key in `public/i18n/en.json` (built into the app) and `sv.json` (fetched), so changing one needs a new build. The English of pages that are fetched apart is in a `texts.en.json` beside them instead, to keep the first download small: such a page calls `useAccountTexts()` or `useQuizTexts()`. `npm test` fails when a language lacks a key, has one that the code does not use, or differs in parameters. A key that the code puts together is listed in `tools/i18n.test.mjs`.

Use one word for one thing. In Swedish: spel, värd, spelare, quiz, fråga, svar, poäng, smeknamn, PIN-kod; "du", and "Ta bort", "Ändra", "Avbryt".

The language is the one chosen before, otherwise the browser's (`src/app/i18n/languages.ts`). `app-language-choice` changes it; `app-shell` has one, and every other page puts in its own. A new language is one more file and a line in `languages.ts`. A route names its page title as `data.title`.

## Conventions

What a player sees from the first question on is not in the first download either (`play/game-views.ts`, and the designs in `game/design/`): a player's page fetches it at once. The build fails when the first download passes its budget (`angular.json`).

Forms use [Signal Forms](https://angular.dev/guide/forms/signals/overview), except the join form, which is in the first download. `src/app/api/problem.ts` turns a failed request into a translation key.
