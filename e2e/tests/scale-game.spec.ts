import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

// A game of one question with a scale: placed by a finger on a phone, kept through a reload, sent by
// one player and left to run out by another.

let quiz: string;

const things = [
  'The first person sets foot on the Moon',
  'The Berlin Wall is torn down by the people',
  'The World Wide Web is opened to everyone',
];
const years = [1969, 1989, 1991];
const text = (id: string, value: string) => ({ id, block: 'text', text: value });
const area = (id: string, ...blocks: object[]) => ({ id, blocks });

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Scale ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = id;
  const ids = things.map((_, index) => `b${index}`);
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 25,
      readingTimeSeconds: 2,
      maxPoints: 1000,
      design: {
        rows: [
          [area('a1', text('q', 'When did it happen?'))],
          [area('a2', { id: 's', block: 'scale', min: 1960, max: 2010 })],
          [area('a3', ...things.map((thing, index) => text(ids[index], thing)))],
        ],
        asks: [
          {
            id: 'k1',
            do: 'place',
            blocks: ids,
            on: 's',
            rule: 'near',
            right: {
              values: Object.fromEntries(ids.map((each, index) => [each, years[index]])),
              full: 0,
              none: 20,
            },
          },
        ],
      },
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

/** A finger on the line, so far down it from the first year to the last. */
async function tapLine(phone: Page, share: number) {
  const line = phone.locator('app-scale-line .line');
  const at = await line.evaluate((element, down) => {
    const axis = element.querySelector('line.axis')!;
    const from = Number(axis.getAttribute('y1'));
    const y = from + down * (Number(axis.getAttribute('y2')) - from);
    // Under what stays at the top of the page.
    let box = element.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    const port = box!.getBoundingClientRect();
    box!.scrollTop +=
      element.getBoundingClientRect().top + y - (port.top + port.height * 0.7);
    return { x: element.getBoundingClientRect().left + 20, y };
  }, share);
  const box = (await line.boundingBox())!;
  await phone.touchscreen.tap(at.x, box.y + at.y);
}

/** A finger that takes `from` and lets go at the height `to`. */
async function drag(phone: Page, from: Locator, to: number) {
  const session = await phone.context().newCDPSession(phone);
  const box = (await from.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: at }],
    });
  await touch('touchStart', y);
  for (let step = 1; step <= 10; step++) await touch('touchMove', y + ((to - y) * step) / 10);
  await touch('touchEnd', to);
  await session.detach();
}

test('things are placed on a scale in a game', async ({ browser, page }) => {
  test.setTimeout(120_000);
  const shot = async (on: Page, name: string) => {
    if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/game-${name}.png` });
  };
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;

  const join = async (nickname: string, width: number, height: number) => {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      locale: 'en-US',
    });
    const phone = await context.newPage();
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill(nickname);
    await phone.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(phone.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
    return phone;
  };
  const anna = await join('Anna', 360, 640);
  const bo = await join('Bo', 390, 844);
  await page.getByRole('button', { name: 'Start the game' }).click();

  const send = anna.locator('.bar .button.big');
  const held = anna.locator('app-scale-line .held .thing');
  const placed = anna.locator('app-scale-line .placed');
  await expect(held).toBeVisible();
  await shot(anna, 'open-360');
  await shot(page, 'open-board-1920');

  // A press on the line, then plus right after.
  await expect(async () => {
    await tapLine(anna, 0.2);
    await expect(placed).toHaveCount(1, { timeout: 500 });
  }).toPass();
  const value = anna.locator('app-scale-line .fine strong');
  await expect(value).toHaveText('1970');
  await anna.getByRole('button', { name: 'Higher' }).tap();
  await expect(value).toHaveText('1971');
  // A finger drags the next one from the top of the page onto the line.
  const panel = (await anna.locator('app-scale-line .panel').boundingBox())!;
  await drag(anna, held, panel.y + panel.height + 150);
  await expect(placed).toHaveCount(2);
  await expect(send).toContainText('2 of 3');
  // The page's button takes the very first press after a drag: it asks about the missing one.
  await drag(anna, placed.first(), panel.y + panel.height + 100);
  await send.tap();
  await expect(send).toContainText('1 missing');

  // The draft comes back after a reload.
  const kept = anna.waitForResponse((response) => response.url().endsWith('/draft'));
  await anna.getByRole('button', { name: 'Lower' }).tap();
  await kept;
  await anna.waitForTimeout(1200);
  await anna.reload();
  await expect(placed).toHaveCount(2);
  await expect(async () => {
    await tapLine(anna, 0.6);
    await expect(placed).toHaveCount(3, { timeout: 500 });
  }).toPass();
  await shot(anna, 'placed-360');
  await expect(send).toHaveText(/Send|Done/);
  await send.tap();

  // Bo places one and lets the time run out.
  await bo.locator('app-scale-line .held .thing').press('ArrowDown');
  await expect(bo.locator('app-scale-line .placed')).toHaveCount(1);
  await expect(page.locator('app-scale-board .row')).toHaveCount(3, { timeout: 40_000 });
  await shot(page, 'closed-board-1920');
  for (const [phone, name] of [
    [anna, '360'],
    [bo, '390'],
  ] as const) {
    await expect(phone.locator('app-scale-line .detail')).toHaveCount(3);
    await phone.locator('app-scale-line').scrollIntoViewIfNeeded();
    await shot(phone, `closed-${name}`);
  }
  // What was filled in counts as Bo's answer.
  await expect(bo.locator('app-scale-line')).toContainText('You: 1985');

  await anna.context().close();
  await bo.context().close();
});
