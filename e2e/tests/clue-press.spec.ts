import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';

// Two presses just after each other on "Next clue" take one clue: in practice, in a shared quiz
// and in a live game.

let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Clue press ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = id;
  const text = (block: string, value: string, step?: number) => ({
    id: block,
    block: 'text',
    text: value,
    step,
  });
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      // Without a time limit only a press brings the next clue.
      timing: 'none',
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: {
        rows: [
          [
            {
              id: 'a1',
              blocks: [
                text('q', 'Which country?'),
                text('c2', 'Sheep.', 2),
                text('c3', 'Kiwis.', 3),
                { id: 'f', block: 'field' },
              ],
            },
          ],
        ],
        asks: [{ id: 'k1', do: 'type', blocks: ['f'], right: { texts: ['New Zealand'] } }],
        stepPoints: [600, 300],
      },
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { shares } = await (await request.get('/api/shares')).json();
  for (const { id, quizId } of shares as { id: string; quizId: string }[]) {
    if (quizId === quiz) await request.delete(`/api/shares/${id}`);
  }
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

/** The second press comes when the clue of the first one has had time to arrive. */
async function pressTwice(page: Page) {
  const button = page.getByRole('button', { name: 'Next clue' });
  await expect(button).toBeVisible();
  // What has just appeared takes no press for a moment.
  await page.waitForTimeout(900);
  await button.click();
  await page.waitForTimeout(120);
  // As a finger would: a click otherwise waits while the button says that it takes no press.
  await button.click({ force: true });
  // Long enough for a second clue to have come, had it been asked for.
  await page.waitForTimeout(1500);
}

test('two presses take one clue in practice', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/quizzes/${quiz}/practice`);
  await pressTwice(page);
  await expect(page.getByText('Clue 2 of 3, 600 points')).toBeVisible();
});

test('two presses take one clue in a shared quiz', async ({ browser, request }) => {
  const made = await request.post('/api/shares', { data: { quizId: quiz } });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const guest = await context.newPage();
  await guest.goto(`/q/${id}`);
  await guest.getByLabel('Nickname').fill('Anna');
  await guest.getByRole('button', { name: 'Start', exact: true }).click();
  await pressTwice(guest);
  await expect(guest.getByText('Clue 2 of 3, 600 points')).toBeVisible();
  await context.close();
});

test('two presses of the host take one clue in a live game', async ({ browser, page }) => {
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;
  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, 'Anna');
  await page.getByRole('button', { name: 'Start the game' }).click();
  await pressTwice(page);
  await expect(phone.getByText('Clue 2 of 3, 600 points')).toBeVisible();
  await context.close();
});
