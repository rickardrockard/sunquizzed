import { randomUUID } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { choice } from '../questions';
import { expectJoined } from '../joined';
import { send } from '../answer';

/** The end of a game on the phones, and the nickname for the next one. */

/** As long as a nickname may be, without a place to break it. */
const LONG = 'W'.repeat(20);

async function join(browser: Browser, pin: string, nickname: string) {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, nickname);
  return phone;
}

/** What has just appeared takes no press for a moment. The last answer closes the question. */
async function pick(phone: Page, name: string) {
  const option = phone.getByRole('button', { name });
  await expect(option).toBeVisible();
  const unpressed = option.and(phone.locator('[aria-pressed="false"]'));
  await expect(async () => {
    if (await unpressed.count()) await unpressed.tap({ timeout: 500 });
    await expect(unpressed).toHaveCount(0, { timeout: 500 });
  }).toPass();
  await send(phone);
}

const fits = (phone: Page) =>
  phone.evaluate(() => {
    const page = document.documentElement;
    return page.scrollHeight <= page.clientHeight && page.scrollWidth <= page.clientWidth;
  });

test('the phones name the winners, and keep the nickname for the next game', async ({
  page,
  browser,
  request,
}) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Winners ${randomUUID()}` },
  });
  const quiz = (await created.json()).id;
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=1`, {
    data: {
      id: randomUUID(),
      timing: 'none',
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: choice('Largest planet?', ['Jupiter', 'Mars']),
    },
  });
  expect(added.status()).toBe(201);

  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;
  const anna = await join(browser, pin, LONG);
  const bo = await join(browser, pin, 'Bo');

  await page.getByRole('button', { name: 'Start the game' }).click();
  await pick(anna, 'Jupiter');
  await pick(bo, 'Mars');
  // Closed, and nobody is named yet.
  await expect(anna.getByRole('heading', { level: 1 })).toHaveText('Correct!');
  await expect(anna.locator('app-standings')).toHaveCount(0);

  await page.getByRole('button', { name: 'Show the final result' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(LONG);
  // Bo has no points, and so no place: named below the winner all the same, on Bo's own phone.
  for (const [phone, rows] of [
    [anna, 1],
    [bo, 2],
  ] as const) {
    await expect(phone.locator('app-standings li')).toHaveCount(rows);
    await expect(phone.locator('app-standings li').first().locator('app-medal')).toBeVisible();
    expect(await fits(phone)).toBe(true);
  }
  await expect(anna.getByRole('heading', { level: 1 })).toHaveText('You won!');

  await bo.getByRole('link', { name: 'Join a new game' }).click();
  await expect(bo.getByLabel('Nickname')).toHaveValue('Bo');
  await bo.getByLabel('Nickname').fill('Bosse');
  await expect(bo.getByLabel('Nickname')).toHaveValue('Bosse');
  // A later visit.
  const later = await anna.context().newPage();
  await later.goto('/play');
  await expect(later.getByLabel('Nickname')).toHaveValue(LONG);

  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  await request.delete(`/api/quizzes/${quiz}?version=${version}`);
  for (const phone of [anna, bo]) {
    await phone.context().close();
  }
});
