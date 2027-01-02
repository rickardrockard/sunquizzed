import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';

// A question of three typed fields with a minus: the phone and the big screen say what a wrong and
// a missed one cost while it is read and while it is open, and the points bear it out.

let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Minus ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

const costs = (on: Page) => on.locator('app-worth li');
const top = async (what: Locator) => (await what.boundingBox())!.y;

test('what a wrong and a missed part cost is told before the answer', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=1`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 3,
      maxPoints: 10,
      design: {
        rows: [
          [
            {
              id: 'a1',
              // Numbers, which are judged without the host.
              blocks: ['Titanic', 'Moon landing', 'Berlin Wall'].flatMap((event, i) => [
                { id: `q${i}`, block: 'text', text: `Year of ${event}` },
                { id: `f${i}`, block: 'field', number: true },
              ]),
            },
          ],
        ],
        asks: [1912, 1969, 1989].map((value, i) => ({
          id: `k${i}`,
          do: 'type',
          blocks: [`f${i}`],
          right: { value, full: 0, none: 0 },
        })),
        minus: { wrong: 5, missed: 1 },
      },
    },
  });
  expect(added.status(), await added.text()).toBe(201);

  await page.setViewportSize({ width: 1366, height: 625 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    locale: 'en-US',
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, 'Anna');
  await page.getByRole('button', { name: 'Start the game' }).click();

  const told = ['Each wrong: −5 points', 'Each missed: −1 point'];
  await expect(phone.locator('app-answers-coming')).toBeVisible();
  await expect(costs(phone)).toHaveText(told);
  await expect(costs(page)).toHaveText(told);
  const first = phone.locator('app-design-view input').first();
  const before = await top(first);

  await expect(phone.locator('app-answers-coming')).toHaveCount(0);
  await expect(costs(phone)).toHaveText(told);
  await expect(costs(page)).toHaveText(told);
  expect(await top(first)).toBe(before);
  // What has just appeared takes no press (GLANCE in frontend/src/app/game/settle.ts).
  await phone.waitForTimeout(500);
  const fields = phone.locator('app-design-view input');
  await fields.nth(0).fill('1912');
  await fields.nth(0).press('Enter');
  await fields.nth(1).fill('1900');
  await fields.nth(1).press('Enter');
  await phone.getByRole('button', { name: /^Send answer \(2 of 3/ }).tap();
  const anyway = phone.getByRole('button', { name: /^Send with 1 missing/ });
  await expect(anyway).toBeVisible();
  // The second press counts first after a moment (SETTLE in frontend/src/app/game/settle.ts).
  await phone.waitForTimeout(1200);
  await anyway.tap();

  // 10 for right, less 5 for wrong and 1 for missed.
  await expect(phone.getByText('1 right, 1 wrong, 1 missed')).toBeVisible({ timeout: 40_000 });
  await expect(phone.locator('.gained')).toHaveText('+4');
  await context.close();
});
