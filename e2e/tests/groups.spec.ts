import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';

// A question with several groups of answers to choose from, made through the API, played with the
// host's screen and a phone.

const text = (id: string, words: string) => ({ id, block: 'text', text: words });
const row = (id: string, ...blocks: object[]) => [{ id, blocks }];

const design = {
  rows: [
    row('a1', text('q', 'Which country, which capital, which language?')),
    row('a2', text('t1', 'Which country?')),
    row('a3', text('b1', 'Norway'), text('b2', 'Sweden')),
    row('a4', text('t2', 'Which capital?')),
    row('a5', text('c1', 'Oslo'), text('c2', 'Bergen')),
    row('a6', text('d1', 'Norwegian'), text('d2', 'Sami'), text('d3', 'Latvian')),
  ],
  asks: [
    { id: 'k1', do: 'click', blocks: ['b1', 'b2'], pick: 'one', right: ['b1'] },
    { id: 'k2', do: 'click', blocks: ['c1', 'c2'], pick: 'one', right: ['c1'] },
    { id: 'k3', do: 'click', blocks: ['d1', 'd2', 'd3'], pick: 'many', right: ['d1', 'd2'] },
  ],
};

let quiz: string;

test.beforeEach(async ({ request }) => {
  const title = `E2E Several groups ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = id;
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 90,
      readingTimeSeconds: 2,
      maxPoints: 1000,
      design,
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

test('each group has its letters and name, and one button sends them all', async ({
  browser,
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;

  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, 'Anna');
  await page.getByRole('button', { name: 'Start the game' }).click();

  const country = phone.getByRole('group', { name: 'Which country?' });
  const capital = phone.getByRole('group', { name: 'Which capital?' });
  // No text of its own, and the one before belongs to the group above.
  const third = phone.getByRole('group', { name: 'Choice 3' });
  const send = phone.getByRole('button', { name: /^(Done|Send with)/ });
  await expect(send).toHaveText('Done, 0 of 3');
  await expect(country.getByRole('button')).toHaveText([/^A\s*Norway/, /^B\s*Sweden/]);
  await expect(capital.getByRole('button')).toHaveText([/^A\s*Oslo/, /^B\s*Bergen/]);

  // Short words stand two by two.
  const [first, second] = await country.getByRole('button').all();
  expect((await second.boundingBox())!.y).toBe((await first.boundingBox())!.y);

  // What has just appeared takes no press for a moment.
  await expect(async () => {
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await capital.getByRole('button', { name: /Bergen/ }).click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');

  await expect(async () => {
    await send.click();
    await expect(send).toHaveText('Send with 1 missing?', { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await third.getByRole('button', { name: /Norwegian/ }).click();
  await third.getByRole('button', { name: /Sami/ }).click();
  await expect(send).toHaveText('Done, 3 of 3');
  // A second press right after the question must not answer it.
  await expect(async () => {
    await send.click();
    await expect(page.getByRole('button', { name: 'Show the final result' })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });

  // The only player has answered, which closed the question.
  const stage = page.locator('app-design-view');
  for (const [name, right, letters] of [
    ['Which country?', ['Norway'], 'AB'],
    ['Which capital?', ['Oslo'], 'AB'],
    ['Choice 3', ['Norwegian', 'Sami'], 'ABC'],
  ] as const) {
    const group = stage.getByRole('group', { name });
    expect((await group.locator('app-answer-mark').allTextContents()).join('')).toBe(letters);
    await expect(group.locator('.d-right .d-words')).toHaveText([...right]);
  }
  await expect(stage.locator('.dc').filter({ hasText: 'Bergen' })).toContainText('1');
  // All of it is in view.
  const view = await stage.locator('.d').evaluate((d) => d.scrollHeight - d.clientHeight);
  expect(view).toBeLessThanOrEqual(1);

  await context.close();
});
