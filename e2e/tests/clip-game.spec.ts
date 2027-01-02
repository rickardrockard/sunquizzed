import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { answer } from '../answer';

// A song in three clues: played by the big screen as each comes, or by each phone at a press.

let quiz: string;

const text = (id: string, value: string) => ({ id, block: 'text', text: value });

/** About half a minute of MP3: the frames of a short sample, over and over. */
function song(): Buffer {
  const sample = readFileSync('/media-samples/sound.mp3');
  // What is before the frames is an ID3 tag, whose length is in bytes 6-9, seven bits in each.
  const tag = 10 + sample.subarray(6, 10).reduce((size, byte) => size * 128 + byte, 0);
  return Buffer.concat(Array(100).fill(sample.subarray(tag)));
}

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Clip ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = id;
  const uploaded = await request.post('/api/media?name=song.mp3', { data: song() });
  expect(uploaded.status()).toBe(201);
  const { file } = await uploaded.json();
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 30,
      readingTimeSeconds: 0,
      maxPoints: 100,
      design: {
        rows: [
          [{ id: 'a1', blocks: [text('q', 'Which song is this?')] }],
          [
            {
              id: 'a2',
              blocks: [
                {
                  id: 'm',
                  block: 'media',
                  file,
                  parts: [
                    { from: 0, to: 2 },
                    { from: 8, to: 10, step: 2 },
                    { from: 16, to: 18, step: 3 },
                  ],
                },
              ],
            },
          ],
          [{ id: 'a3', blocks: [text('yes', 'This one'), text('no', 'That one')] }],
        ],
        asks: [{ id: 'k1', do: 'click', blocks: ['yes', 'no'], right: ['yes'], pick: 'one' }],
        stepPoints: [60, 30],
      },
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

const shot = async (on: Page, name: string) => {
  if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

/** A game in Swedish, with the big screen and one phone. */
async function game(browser: Browser, page: Page) {
  await page.addInitScript(() => localStorage.setItem('sunquizzed.language', 'sv'));
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Starta spel', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;
  const phone = await (
    await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      locale: 'sv-SE',
    })
  ).newPage();
  const fetched: string[] = [];
  phone.on('request', (request) => {
    if (request.url().endsWith('.mp3')) fetched.push(request.url());
  });
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Smeknamn').fill('Anna');
  await phone.getByRole('button', { name: 'Gå med', exact: true }).click();
  await page.getByRole('button', { name: 'Starta spelet' }).click();
  return { phone, fetched };
}

/** Where the sound of the big screen or a phone is, while it plays. */
const playingAt = (on: Page) =>
  on
    .locator('audio')
    .evaluate((audio: HTMLAudioElement) => (audio.paused ? null : Math.floor(audio.currentTime)));

const sizes = [
  [1920, 1200],
  [1366, 768],
] as const;

test('the big screen plays each clue as it comes', async ({ browser, page }) => {
  const { phone } = await game(browser, page);
  const buttons = page.locator('app-design-clip button');
  await expect.poll(() => playingAt(page)).toBe(0);
  await expect(buttons).toHaveCount(3);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await shot(page, `clue1-screen-${width}`);
  }
  await expect(phone.getByText('Spelas på storskärmen')).toBeVisible();
  await shot(phone, 'clue1-phone-host-390');
  // It stops where the part ends.
  await expect.poll(() => playingAt(page)).toBeNull();

  await page.getByRole('button', { name: 'Nästa ledtråd' }).click();
  await expect.poll(() => playingAt(page)).toBe(8);
  await page.getByRole('button', { name: 'Nästa ledtråd' }).click();
  await expect.poll(() => playingAt(page)).toBe(16);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await shot(page, `clue3-screen-${width}`);
  }
  // An earlier one is heard again.
  await buttons.first().click();
  await expect.poll(() => playingAt(page)).toBe(0);

  // Nothing starts by itself after a reload.
  await page.reload();
  await expect(buttons).toHaveCount(3);
  await page.waitForTimeout(1000);
  expect(await playingAt(page)).toBeNull();

  await answer(phone, /This one/);
  await expect(phone.locator('app-design-clip button')).toHaveCount(3);
  await shot(phone, 'closed-phone-host-390');
  await phone.context().close();
});

test('each phone plays at a press when the players do', async ({ browser, page, request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const changed = await request.patch(`/api/quizzes/${quiz}?version=${version}`, {
    data: { playback: 'players' },
  });
  expect(changed.status()).toBe(200);
  const { phone, fetched } = await game(browser, page);
  const buttons = phone.locator('app-design-clip button');
  await expect(buttons).toHaveCount(3);
  await expect(page.getByText('Var och en spelar')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await shot(page, 'players-screen-1366');
  expect(fetched).toEqual([]);

  await buttons.first().tap();
  await expect.poll(() => playingAt(phone)).toBe(0);
  await shot(phone, 'players-phone-390');

  await page.getByRole('button', { name: 'Nästa ledtråd' }).click();
  await expect(buttons.nth(1)).toHaveAttribute('aria-disabled', 'false');
  expect(await playingAt(phone)).toBeNull();
  await buttons.nth(1).tap();
  await expect.poll(() => playingAt(phone)).toBe(8);
  await phone.setViewportSize({ width: 360, height: 640 });
  await shot(phone, 'players-phone-360');
  await phone.context().close();
});
