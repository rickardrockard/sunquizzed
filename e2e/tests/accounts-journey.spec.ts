import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { deleteUsers, fillRegistration, newUser, refuseToTakeQuizzes } from '../login';
import { expectJoined } from '../joined';
import { send } from '../answer';

// Milestone 4 as people use it, from the first visit to the histories: through the pages only.
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };

test.beforeAll(refuseToTakeQuizzes);

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** Presses "Log in" on the page shown, registers on Keycloak's pages and waits to be back. */
async function registerHere(page: Page, user: ReturnType<typeof newUser>) {
  await page.getByRole('link', { name: 'Log in', exact: true }).click();
  await fillRegistration(page, user.username, user.password);
  await expect(page.getByText(`Logged in as ${user.username}.`)).toBeVisible();
}

async function newPage(browser: Browser, contexts: BrowserContext[], options = {}) {
  const context = await browser.newContext(options);
  contexts.push(context);
  return context.newPage();
}

async function join(page: Page, pin: string, nickname: string) {
  await page.goto(`/play/${pin}`);
  await page.getByLabel('Nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(page, nickname);
}

/** Options that have just appeared take no press: a moment, as a player needs to read them. */
async function press(phone: Page, option: RegExp) {
  const button = phone.getByRole('button', { name: option });
  await expect(button).toBeVisible();
  await phone.waitForTimeout(500);
  await button.click();
  await send(phone);
}

async function addQuestion(page: Page, text: string, answers: [string, string]) {
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: /Pick the right answer/ }).click();
  await page.getByRole('textbox', { name: 'Write your question or a text' }).fill(text);
  await page.getByRole('textbox', { name: 'Answer 1' }).fill(answers[0]);
  await page.getByRole('textbox', { name: 'Answer 2' }).fill(answers[1]);
  await page.getByRole('button', { name: 'Right: answer A' }).click();
  await page.getByRole('button', { name: 'Save question' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
}

test('register, make a quiz, host it, and find it in the histories', async ({
  browser,
  request,
}) => {
  // Two registrations, and two questions that are read before they are answered.
  test.slow();
  const [host, player] = [newUser(), newUser()];
  const title = `E2E Journey ${randomUUID()}`;
  const contexts: BrowserContext[] = [];
  try {
    const board = await newPage(browser, contexts);
    const anna = await newPage(browser, contexts, PHONE);
    const gus = await newPage(browser, contexts, PHONE);

    await test.step('the host registers and makes a quiz', async () => {
      await board.goto('/');
      await registerHere(board, host);
      await board.getByRole('link', { name: 'Your quizzes' }).click();
      await board.getByLabel('Title of a new quiz').fill(title);
      await board.getByRole('button', { name: 'Create quiz' }).click();
      await board.getByRole('link', { name: title, exact: true }).click();
      await addQuestion(board, 'Capital of Norway?', ['Oslo', 'Bergen']);
      await addQuestion(board, 'Capital of Sweden?', ['Stockholm', 'Uppsala']);
    });

    let pin = '';
    await test.step('a logged-in player and a guest join', async () => {
      await board.getByRole('link', { name: 'Your quizzes' }).click();
      await board.getByRole('button', { name: `Start game: “${title}”` }).click();
      await expect(board).toHaveURL(/\/host\/\d{6}$/);
      pin = new URL(board.url()).pathname.split('/').pop()!;
      await anna.goto('/');
      await registerHere(anna, player);
      await join(anna, pin, 'Anna');
      await join(gus, pin, 'Gus');
      await board.getByRole('button', { name: 'Start the game' }).click();
    });

    await test.step('the game is played', async () => {
      // Anna gets the first right and the second wrong; Gus gets both wrong.
      await press(anna, /Oslo/);
      await press(gus, /Bergen/);
      await expect(heading(anna)).toHaveText('Correct!');
      await board.getByRole('button', { name: 'Show the leaderboard' }).click();
      await board.getByRole('button', { name: 'Next question' }).click();
      await press(anna, /Uppsala/);
      await press(gus, /Uppsala/);
      await expect(heading(anna)).toHaveText('Wrong answer');
      await board.getByRole('button', { name: 'Show the final result' }).click();
      await expect(heading(anna)).toHaveText('You won!');
    });

    await test.step('the player finds the game, question by question', async () => {
      await anna.goto('/history');
      // Saved after the game has ended, on a thread of its own.
      await expect(async () => {
        await anna.reload();
        await expect(anna.getByRole('link', { name: title })).toBeVisible({
          timeout: 2_000,
        });
      }).toPass();
      const entry = anna.getByRole('link', { name: title });
      await expect(entry).toContainText('Place 1 of 2');
      await expect(entry).toContainText('1 of 2 correct');
      await entry.click();
      await expect(heading(anna)).toHaveText(title);
      // A question with a design has no heading of its own: each says which it is.
      const questions = anna.getByRole('listitem').filter({ hasText: /Question \d of 2/ });
      await expect(questions).toHaveCount(2);
      await expect(questions.nth(0)).toContainText('Capital of Norway?');
      await expect(questions.nth(0)).toContainText('Correct!');
      await expect(questions.nth(1)).toContainText('Capital of Sweden?');
      await expect(questions.nth(1)).toContainText('Wrong answer');
      // Anna hosted nothing: said only once the list has come, unlike the heading.
      await anna.goto('/history/hosted');
      await expect(anna.getByText('You have not hosted any games yet.')).toBeVisible();
    });

    await test.step('the host finds the game with every player, the guest included', async () => {
      await board.goto('/history/hosted');
      const entry = board.getByRole('link', { name: title });
      await expect(entry).toContainText('2 players');
      await entry.click();
      const rows = board.locator('.players li');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText('Anna');
      await expect(rows.nth(1)).toContainText('Gus');
      await expect(rows.nth(1)).toContainText('0 points');
      // The host played nothing.
      await board.goto('/history');
      await expect(board.getByText('You have not played any games yet.')).toBeVisible();
    });

    await test.step('the guest has no history', async () => {
      await gus.goto('/history');
      // Asked for in place of the list, once the server has refused it.
      await expect(gus.getByRole('heading', { name: 'Log in to see your games' })).toBeVisible();
      await expect(gus.getByRole('link', { name: title })).toHaveCount(0);
    });
  } finally {
    await deleteUsers(request, host.username, player.username);
    await Promise.all(contexts.map((context) => context.close()));
  }
});
