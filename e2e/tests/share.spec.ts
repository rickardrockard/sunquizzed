import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';

// A quiz shared by a link: its owner makes the link, a guest in another browser plays it with a
// clue and with two fields, is on the leaderboard, is taken off it, and the link is removed.

let quiz: string;
let title: string;

test.beforeEach(async ({ request }) => {
  title = `E2E Share ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  let { id, version } = await created.json();
  quiz = id;
  const text = (block: string, value: string, step?: number) => ({
    id: block,
    block: 'text',
    text: value,
    step,
  });
  const field = (block: string) => ({ id: block, block: 'field' });
  const typed = (id: string, block: string, right: string) => ({
    id,
    do: 'type',
    blocks: [block],
    right: { texts: [right] },
  });
  const designs = [
    {
      rows: [
        [
          {
            id: 'a1',
            blocks: [text('q', 'Which country?'), text('c2', 'Wellington.', 2), field('f')],
          },
        ],
      ],
      asks: [typed('k1', 'f', 'New Zealand')],
      stepPoints: [600],
    },
    {
      rows: [[{ id: 'a1', blocks: [text('q', 'Name two capitals.'), field('f'), field('g')] }]],
      asks: [typed('k1', 'f', 'Oslo'), typed('k2', 'g', 'Rome')],
    },
  ];
  for (const design of designs) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        // With clues the player asks for the next one only where no time brings it.
        timing: 'stepPoints' in design ? 'none' : 'limit',
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        design,
      },
    });
    expect(added.status()).toBe(201);
    ({ version } = await added.json());
  }
});

test.afterEach(async ({ request }) => {
  const { shares } = await (await request.get('/api/shares')).json();
  for (const { id, quizId } of shares as { id: string; quizId: string }[]) {
    if (quizId === quiz) await request.delete(`/api/shares/${id}`);
  }
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

test('a guest plays a shared quiz from its link and is on the leaderboard', async ({
  browser,
  page,
}) => {
  await page.goto('/quizzes');
  await page.getByRole('button', { name: `Share ${title} by link` }).click();
  await page.getByRole('button', { name: 'Make a link' }).click();
  const link = (await page.locator('li[data-share] .link').textContent())!.trim();
  expect(link).toMatch(/\/q\/[0-9a-f-]{36}$/);

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const guest = await context.newPage();
  await guest.goto(new URL(link).pathname);
  await expect(guest.getByRole('heading', { name: title })).toBeVisible();
  await guest.getByLabel('Nickname').fill('Åsa');
  await guest.getByRole('button', { name: 'Start', exact: true }).click();
  // What has just appeared takes no press for a moment.
  const settle = () => guest.waitForTimeout(500);
  const send = async () => {
    await expect(async () => {
      await guest.getByRole('button', { name: 'Send answer' }).tap({ timeout: 1000 });
      await expect(guest.getByRole('button', { name: 'Send answer' })).toBeHidden();
    }).toPass({ timeout: 8000 });
  };

  await expect(guest.getByText('Clue 1 of 2, 1,000 points')).toBeVisible();
  await settle();
  await guest.getByRole('button', { name: 'Next clue' }).click();
  await expect(guest.getByText('Wellington.')).toBeVisible();
  await guest.locator('app-design-view input').fill('new zealand');
  await send();
  await expect(guest.getByText('+600')).toBeVisible();
  await settle();
  await guest.getByRole('button', { name: 'Next question' }).click();

  // What is filled in is kept by the server, and survives a reload.
  const kept = guest.waitForResponse((response) => response.url().endsWith('/run/draft'));
  await guest.locator('app-design-view input').first().fill('Oslo');
  expect((await kept).status()).toBe(204);
  await guest.reload();
  await expect(guest.locator('app-design-view input').first()).toHaveValue('Oslo');
  await guest.locator('app-design-view input').last().fill('Rome');
  await settle();
  await guest.getByRole('button', { name: 'Send answer (2 of 2)' }).click();
  await expect(guest.getByText('+2,000')).toBeVisible();
  await settle();
  // The total is on the screen before the run is finished, so wait for the server.
  const finished = guest.waitForResponse((response) => response.url().endsWith('/run/advance'));
  await guest.getByRole('button', { name: 'See the result' }).click();
  expect((await finished).status()).toBe(204);
  await expect(guest.getByText('2,600').first()).toBeVisible();

  await page.getByRole('button', { name: 'Leaderboard' }).click();
  await expect(page.getByText('Åsa')).toBeVisible();
  await page.getByRole('button', { name: 'Take Åsa off the leaderboard' }).click();
  await page.getByRole('button', { name: 'Take off', exact: true }).click({ delay: 900 });
  await expect(page.getByText('Nobody has finished yet.')).toBeVisible();
  await guest.reload();
  await expect(guest.getByText('Your result is no longer here.')).toBeVisible();

  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Remove the link' }).click({ delay: 900 });
  await expect(page.getByText('No links yet.')).toBeVisible();
  await guest.goto(new URL(link).pathname);
  await expect(guest.getByText('There is no such shared quiz.')).toBeVisible();
  await context.close();
});
