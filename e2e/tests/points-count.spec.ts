import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { png, remove, upload } from '../media';
import { expectJoined } from '../joined';

// A map with a country marked, whose name and capital are typed and whose flag is clicked, worth
// 1, 3 and 5 points by how many are right: set in the studio and played on a phone.

let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Points ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

const shot = async (on: Page, name: string) => {
  if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/points-${name}.png` });
};

const text = (id: string, words: string) => ({ id, block: 'text', text: words });

test('two right of three give 3 of 1, 3 and 5 points', async ({
  browser,
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const files: string[] = [];
  try {
    for (const width of [300, 320, 340]) {
      const sent = await upload(page.request, baseURL!, png(width, 200));
      expect(sent.status(), await sent.text()).toBe(201);
      files.push((await sent.json()).file);
    }
    const id = randomUUID();
    const map = {
      id: 'm',
      block: 'map',
      view: { west: -10, south: 50, east: 35, north: 72 },
      layers: ['borders'],
      marks: [{ area: 'NO' }],
    };
    const flags = files.map((file, i) => ({ id: `p${i}`, block: 'media', file }));
    const added = await request.post(`/api/quizzes/${quiz}/questions?version=1`, {
      data: {
        id,
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 500,
        design: {
          rows: [
            [{ id: 'a1', blocks: [map] }],
            [
              { id: 'a2', blocks: [text('q1', 'Country'), { id: 'f1', block: 'field' }] },
              { id: 'a3', blocks: [text('q2', 'Capital'), { id: 'f2', block: 'field' }] },
            ],
            [{ id: 'a4', blocks: flags }],
          ],
          asks: [
            { id: 'k1', do: 'type', blocks: ['f1'], right: { texts: ['Norway'] } },
            { id: 'k2', do: 'type', blocks: ['f2'], right: { texts: ['Oslo'] } },
            { id: 'k3', do: 'click', pick: 'one', blocks: ['p0', 'p1', 'p2'], right: ['p0'] },
          ],
        },
      },
    });
    expect(added.status(), await added.text()).toBe(201);

    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(`/quizzes/${quiz}/studio/${id}`);
    await page.getByText('Time and points').click();
    await page.getByRole('radio', { name: 'by how many are right' }).check();
    await page.getByLabel('1 right').fill('1');
    await page.getByLabel('2 right').fill('3');
    await expect(page.getByLabel('3 right')).toHaveValue('5');
    await shot(page, 'studio-1366');
    await page.setViewportSize({ width: 360, height: 640 });
    await page.getByLabel('3 right').scrollIntoViewIfNeeded();
    await shot(page, 'studio-360');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole('button', { name: 'Save question' }).first().click();
    await expect(page.getByRole('heading', { name: 'Saved' })).toBeVisible();
    const kept = await (await request.get(`/api/quizzes/${quiz}`)).json();
    expect(kept.questions[0].design.pointsByCount).toEqual([1, 3, 5]);
    await page.goto(`/quizzes/${quiz}`);
    await expect(page.getByText('up to 5 points')).toBeVisible();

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

    // Told before anything is answered.
    await expect(phone.locator('app-worth li')).toHaveText([
      '1 right: 1 point',
      '2 right: 3 points',
      '3 right: 5 points',
    ]);
    await expect(page.locator('app-worth li')).toHaveCount(3);
    await expect(phone.locator('app-design-view .d-press')).toHaveCount(3);
    // What has just appeared takes no press (GLANCE in frontend/src/app/game/settle.ts).
    await phone.waitForTimeout(500);
    await shot(phone, 'open-360');
    await shot(page, 'open-board');
    const fields = phone.locator('app-design-view input');
    await fields.nth(0).fill('Norway');
    await fields.nth(0).press('Enter');
    await fields.nth(1).fill('Oslo');
    await fields.nth(1).press('Enter');
    await phone.locator('app-design-view .d-press').nth(1).tap();
    const answered = phone.waitForResponse((response) => response.url().endsWith('/answers'), {
      timeout: 5000,
    });
    await phone.getByRole('button', { name: /^Send answer \(3 of 3/ }).tap();
    expect((await answered).ok()).toBe(true);

    await expect(phone.getByText('2 right, 1 wrong, 0 missed')).toBeVisible({ timeout: 40_000 });
    await expect(phone.locator('.gained')).toHaveText('+3');
    await shot(phone, 'closed-360');
    await shot(page, 'closed-board');
    await context.close();
  } finally {
    for (const file of files) {
      await remove(page.request, baseURL!, file);
    }
  }
});
