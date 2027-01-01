import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { typed } from '../questions';
import { expectJoined } from '../joined';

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
const field = (phone: Page) => phone.locator('app-design-view input');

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
  request,
}) => {
  const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=1`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: typed(QUESTION, ['Oslo']),
    },
  });
  expect(added.status()).toBe(201);
  await host.goto(`/quizzes/${quiz.id}`);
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
    await expectJoined(phone, nickname);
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
      Object.defineProperty(visualViewport!, 'height', {
        configurable: true,
        value: 300,
      });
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
    await expect(host.getByText(`/host/${pin}/answers`)).toHaveCount(0);
    await host.getByRole('button', { name: 'Judge on your phone' }).click();
    await expect(host.getByText(`/host/${pin}/answers`)).toBeVisible();
    await expect(host.getByText('Christiania')).toHaveCount(0);

    await row(judge, 'Christiania').getByRole('button', { name: 'Right' }).click();
    await expect(judge.getByText('All answers are judged.')).toBeVisible();
    // Players learn nothing before the question closes.
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
    // The last player's answer closes the question.
    await send(bo, 'Bergen');
  });

  await test.step('closed, the game waits for the last ruling', async () => {
    await expect(heading(anna)).toHaveText('Correct!');
    await expect(heading(bo)).toHaveText('The host is still judging');
    const next = host.getByRole('button', { name: 'Show the final result' });
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(host.getByText('1 answer waits. Judge it to go on.')).toBeVisible();

    // The same list on the big screen, by itself.
    await expect(row(host, 'Bergen')).toBeVisible();
    // A press in the first moment is not taken as meant for the list.
    await host.waitForTimeout(1000);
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

test('a free text question is judged on the big screen, with no second device', async ({
  browser,
  page: host,
  request,
}) => {
  const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=1`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: typed(QUESTION, ['Oslo']),
    },
  });
  expect(added.status()).toBe(201);
  await host.goto(`/quizzes/${quiz.id}`);
  await host.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  const contexts = [await browser.newContext(PHONE), await browser.newContext(PHONE)];
  const [anna, bo] = await Promise.all(contexts.map((context) => context.newPage()));
  for (const [phone, nickname] of [
    [anna, 'Anna'],
    [bo, 'Bo'],
  ] as const) {
    await phone.goto(`/play/${pin}`);
    await phone.locator('#nickname').fill(nickname);
    await phone.locator('button[type=submit]').click();
    await expectJoined(phone, nickname);
  }
  await host.getByRole('button', { name: 'Start the game' }).click();
  await send(anna, 'Christiania');
  await send(bo, 'Bergen');

  // The list opens by itself, and stays when all are judged.
  await expect(row(host, 'Christiania')).toBeVisible();
  await host.reload();
  await expect(row(host, 'Christiania')).toBeVisible();
  await host.waitForTimeout(1000);
  await row(host, 'Christiania').getByRole('button', { name: 'Right' }).click();
  await row(host, 'Bergen').getByRole('button', { name: 'Wrong' }).click();
  await expect(host.getByText('All answers are judged.')).toBeVisible();
  await expect(heading(anna)).toHaveText('Correct!');
  await expect(heading(bo)).toHaveText('Wrong answer');
  await host.getByRole('button', { name: 'Done' }).click();
  await expect(host.locator('app-judging-list')).toHaveCount(0);
  await host.getByRole('button', { name: 'Show the final result' }).click();

  for (const context of contexts) {
    await context.close();
  }
});
