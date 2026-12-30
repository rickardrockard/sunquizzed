import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';

const PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true };
const QUESTION = 'Capital of Norway?';

/** A quiz of this run's own. Its game ends on its own. */
let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Free text ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = { id: (await created.json()).id, title };
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const field = (phone: Page) => phone.getByRole('textbox', { name: 'Your answer' });

/** One of the listed answers on the judging page. */
const row = (page: Page, text: string) =>
  page.locator('app-judging-list .list li').filter({ hasText: text });

async function send(phone: Page, text: string) {
  await field(phone).fill(text);
  // A field that has just appeared takes no press for a moment.
  await phone.waitForTimeout(500);
  await phone.getByRole('button', { name: 'Send answer' }).click();
}

test('a free text question is judged on the host’s phone', async ({
  browser,
  asHost,
  page: host,
}) => {
  await test.step('the host writes the question', async () => {
    await host.goto(`/quizzes/${quiz.id}`);
    await host.getByRole('button', { name: 'Add question' }).click();
    await host.getByLabel('Question type').selectOption({ label: 'Free text' });
    await expect(host.getByText('You judge all other answers during the game.')).toBeVisible();
    await host.locator('#question-text').fill(QUESTION);
    await host.getByRole('textbox', { name: 'Accepted answer 1' }).fill('Oslo');
    await host.locator('#question-reading').fill('0');
    await host.getByRole('button', { name: 'Save question' }).click();
    await expect(host.getByText('The question is saved.')).toBeVisible();
  });

  await host.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  const contexts = [
    await browser.newContext(PHONE),
    await browser.newContext(PHONE),
    await browser.newContext(PHONE),
  ];
  const [anna, bo, judge] = await Promise.all(contexts.map((context) => context.newPage()));
  for (const [phone, nickname] of [
    [anna, 'Anna'],
    [bo, 'Bo'],
  ] as const) {
    await phone.goto(`/play/${pin}`);
    await phone.locator('#nickname').fill(nickname);
    await phone.locator('button[type=submit]').click();
    await expect(heading(phone)).toHaveText('You’re in!');
  }
  // The host's phone is logged in, and has no token of the game.
  await asHost(contexts[2]);
  await judge.goto(`/host/${pin}/answers`);
  await expect(heading(judge)).toHaveText('Nothing to judge yet');
  await host.getByRole('button', { name: 'Start the game' }).click();

  await test.step('what a player has typed survives a reload', async () => {
    await field(anna).fill('Christi');
    await anna.reload();
    await expect(field(anna)).toHaveValue('Christi');
  });

  await test.step('with the keyboard up, the field and its button are in view', async () => {
    await field(anna).focus();
    // There is no real keyboard here: what it leaves of the window is said to be 300 px.
    await anna.evaluate(() => {
      Object.defineProperty(visualViewport!, 'height', { configurable: true, value: 300 });
      visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect(anna.getByRole('button', { name: 'Send answer' })).toBeInViewport({ ratio: 1 });
    await expect(field(anna)).toBeInViewport({ ratio: 1 });
    await anna.evaluate(() => {
      delete (visualViewport as { height?: number }).height;
    });
    await field(anna).blur();
  });

  await test.step('answers come in: the big screen only counts them', async () => {
    await send(anna, 'Christiania');
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
    await expect(row(judge, 'Christiania')).toContainText('×1');
    await expect(host.getByText('1 answer waits to be judged')).toBeVisible();
    await expect(host.getByText(`/host/${pin}/answers`)).toBeVisible();
    await expect(host.getByText('Christiania')).toHaveCount(0);

    await row(judge, 'Christiania').getByRole('button', { name: 'Right' }).click();
    await expect(judge.getByText('All answers are judged.')).toBeVisible();
    await expect(host.getByText('No answer waits to be judged')).toBeVisible();
    // Players learn nothing before the question closes.
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
    // The last player's answer closes the question.
    await send(bo, 'Bergen');
  });

  await test.step('closed, the game waits for the last ruling', async () => {
    await expect(heading(anna)).toHaveText('Correct!');
    await expect(heading(bo)).toHaveText('The host is still judging');
    await expect(bo.getByText('Oslo')).toBeVisible();
    const next = host.getByRole('button', { name: 'Show the final result' });
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(host.getByText('1 answer waits. Judge it to go on.')).toBeVisible();

    // The same list on the big screen.
    await host.getByRole('button', { name: 'Answers' }).click();
    await expect(row(host, 'Bergen')).toBeVisible();
    await host.getByRole('button', { name: 'Close' }).click();

    await judge.getByRole('button', { name: 'The rest are wrong' }).click();
    const asked = judge.getByRole('dialog');
    await expect(asked.getByText('Bergen')).toBeVisible();
    await asked.getByRole('button', { name: 'Yes, mark as wrong' }).click();
    await expect(heading(bo)).toHaveText('Wrong answer');
    await expect(next).toHaveAttribute('aria-disabled', 'false');
  });

  await test.step('a ruling can be changed', async () => {
    await row(judge, 'Bergen').getByRole('button', { name: 'Right' }).click();
    await expect(heading(bo)).toHaveText('Correct!');
    await row(judge, 'Bergen').getByRole('button', { name: 'Wrong' }).click();
    await expect(heading(bo)).toHaveText('Wrong answer');
    await host.getByRole('button', { name: 'Show the final result' }).click();
    await expect(heading(judge)).toHaveText('The game is over');
  });

  for (const context of contexts) {
    await context.close();
  }
});
