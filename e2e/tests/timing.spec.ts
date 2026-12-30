import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';

const PICK_ONE = '5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25';
const PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true };
const BONUS = 'Speed gives no extra points';
const WAITS = 'The question stays open until everyone has answered, or you end it.';

/** A quiz of this run's own, with a question for each timing. Its game ends on its own. */
let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Timing ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = { id, title };
  for (const [index, text] of ['Fast?', 'Calm?', 'Endless?'].entries()) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version + index}`, {
      data: {
        id: randomUUID(),
        typeId: PICK_ONE,
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        content: [{ text }],
        input: {
          options: [
            { id: 'a', text: 'Yes' },
            { id: 'b', text: 'No' },
          ],
        },
        scoring: { correct: ['a'] },
      },
    });
    expect(added.status()).toBe(201);
  }
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const clocks = (page: Page) => page.locator('[role=timer], app-timeline');
const gained = async (page: Page) =>
  Number((await page.locator('.gained').textContent())!.replace(/\D/g, ''));

/** Chooses the timing of a question in the editor, and saves it. */
async function timeQuestion(page: Page, number: number, choice: string) {
  await page.getByRole('button', { name: `Edit question ${number}` }).click();
  await page.getByRole('radio', { name: choice, exact: true }).check();
  // Without a time bonus the quiz made it worth 1 point: the points below need more.
  await page.locator('#question-points').fill('1000');
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByText('The question is saved.')).toBeVisible();
}

/** Options that have just appeared take no press: a moment, as a player needs to read them. */
async function answer(phone: Page, option: 'Yes' | 'No') {
  const button = phone.getByRole('button', { name: new RegExp(option) });
  await expect(button).toBeVisible();
  await phone.waitForTimeout(500);
  await button.click();
}

test('a quiz is played with all three timings', async ({ browser, page: host }) => {
  await test.step('the quiz has no time limit, and two questions choose their own', async () => {
    await host.goto(`/quizzes/${quiz.id}`);
    await host.getByRole('button', { name: 'Change time to answer' }).click();
    await host.getByRole('radio', { name: 'No time limit' }).check();
    await host.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(host.getByText('Time to answer: No time limit')).toBeVisible();
    await expect(host.locator('app-question-summary > p:first-child').first()).toContainText(
      '1 point',
    );
    await timeQuestion(host, 1, 'Time limit, faster answers score more');
    await timeQuestion(host, 2, 'Time limit, speed gives no extra points');

    const summaries = host.locator('app-question-summary > p:first-child');
    await expect(summaries.nth(0)).toContainText('60 seconds');
    await expect(summaries.nth(1)).toContainText('60 seconds, no speed bonus');
    await expect(summaries.nth(2)).toContainText('No time limit');
    await expect(summaries.nth(2)).not.toContainText('seconds');
  });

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
    await expect(heading(phone)).toHaveText('You’re in!');
  }
  await host.getByRole('button', { name: 'Start the game' }).click();

  await test.step('a limit where faster answers score more', async () => {
    for (const page of [host, anna]) {
      await expect(heading(page)).toHaveText('Fast?');
      await expect(page.getByRole('timer')).toBeVisible();
      await expect(page.getByText(BONUS)).toHaveCount(0);
    }
    await answer(anna, 'Yes');
    // Some of the 60 seconds pass, so that Bo's points are fewer.
    await bo.waitForTimeout(3000);
    await answer(bo, 'Yes');
    await expect(heading(anna)).toHaveText('Correct!');
    await expect(heading(bo)).toHaveText('Correct!');
    expect(await gained(anna)).toBeGreaterThan(await gained(bo));
  });

  await test.step('a limit where speed gives nothing', async () => {
    await host.getByRole('button', { name: 'Show the leaderboard' }).click();
    await host.getByRole('button', { name: 'Next question' }).click();
    for (const page of [host, anna, bo]) {
      await expect(heading(page)).toHaveText('Calm?');
      await expect(page.getByRole('timer')).toBeVisible();
      await expect(page.getByText(BONUS)).toBeVisible();
    }
    await answer(anna, 'Yes');
    await bo.waitForTimeout(3000);
    await answer(bo, 'Yes');
    await expect(heading(bo)).toHaveText('Correct!');
    expect(await gained(anna)).toBe(1000);
    expect(await gained(bo)).toBe(1000);
  });

  await test.step('no limit: no clock, and the game waits', async () => {
    await host.getByRole('button', { name: 'Show the leaderboard' }).click();
    await host.getByRole('button', { name: 'Next question' }).click();
    for (const page of [host, anna, bo]) {
      await expect(heading(page)).toHaveText('Endless?');
      await expect(clocks(page)).toHaveCount(0);
    }
    await expect(anna.getByText('No time limit')).toBeVisible();
    await expect(host.getByText(WAITS)).toBeVisible();
    await answer(anna, 'Yes');
    await expect(host.getByText('1 of 2', { exact: true })).toBeVisible();

    // The list of players says that answers are waited for, and has no clock either.
    await host.getByRole('button', { name: 'Players' }).click();
    const list = host.getByRole('dialog');
    await expect(list.getByText('Waiting for answers')).toBeVisible();
    await expect(list.getByRole('timer')).toHaveCount(0);
    await list.getByRole('button', { name: 'Close' }).click();

    await host.getByRole('button', { name: 'End question now' }).click();
    await expect(heading(anna)).toHaveText('Correct!');
    await expect(heading(bo)).toHaveText('The question closed');
    // The third was left at the quiz's default.
    expect(await gained(anna)).toBe(1);
    await expect(host.getByText(WAITS)).toBeHidden();
  });

  for (const context of contexts) {
    await context.close();
  }
});
