import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

// A game of pairs and of sorting: dragged by a finger on a small phone, pressed and keyed on
// another, kept through a reload, and shown once closed on the phones and on the big screen.

let quiz: string;

const text = (id: string, value: string) => ({
  id,
  block: 'text',
  text: value,
});
const area = (id: string, ...blocks: object[]) => ({ id, blocks });

const countries = ['Norway', 'Portugal', 'Slovenia', 'Ireland', 'Austria', 'Greece'];
const capitals = ['Oslo', 'Lisbon', 'Ljubljana', 'Dublin', 'Vienna', 'Athens'];
const groups = ['Mammals', 'Birds', 'Fish'];
const animals = [
  ['Whale', 'Bat', 'Otter', 'Seal'],
  ['Eagle', 'Penguin', 'Swift', 'Kiwi'],
  ['Shark', 'Eel', 'Trout', 'Seahorse'],
];

/** A picture of one colour. */
function png(width: number, height: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 90)]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(line)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Drag ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  let { id, version } = await created.json();
  quiz = id;
  const uploaded = await request.post('/api/media', { data: png(400, 300) });
  expect(uploaded.status()).toBe(201);
  const { name: file } = await uploaded.json();

  // The second question has a clue.
  const question = async (design: object) => {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 60,
        readingTimeSeconds: 2,
        maxPoints: 100,
        design,
      },
    });
    expect(added.status()).toBe(201);
    version = (await (await request.get(`/api/quizzes/${id}`)).json()).version;
  };
  const places = countries.map((country, i) => text(`l${i}`, country));
  const things: object[] = capitals.map((capital, i) => text(`r${i}`, capital));
  places[5] = {
    id: 'l5',
    block: 'media',
    file,
    width: 400,
    height: 300,
  } as never;
  await question({
    rows: [
      [area('a1', text('q', 'Which capital belongs to which country?'))],
      [area('a2', ...places), area('a3', ...things)],
    ],
    asks: [
      {
        id: 'k1',
        do: 'drag',
        blocks: capitals.map((_, i) => `r${i}`),
        to: countries.map((_, i) => `l${i}`),
        right: Object.fromEntries(capitals.map((_, i) => [`r${i}`, `l${i}`])),
      },
    ],
  });
  const sorted = animals.flatMap((list, g) => list.map((_, i) => `t${g}${i}`));
  await question({
    rows: [
      [
        area('a1', text('q', 'What kind of animal?'), {
          id: 'c',
          block: 'text',
          text: 'Some of them lay eggs.',
          step: 2,
        }),
      ],
      groups.map((group, g) => area(`g${g}`, text(`h${g}`, group))),
      [area('a4', ...animals.flatMap((list, g) => list.map((n, i) => text(`t${g}${i}`, n))))],
    ],
    asks: [
      {
        id: 'k1',
        do: 'drag',
        blocks: sorted,
        to: groups.map((_, g) => `g${g}`),
        right: Object.fromEntries(sorted.map((each) => [each, `g${each[1]}`])),
      },
    ],
    stepPoints: [50],
  });
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

/** A finger takes `from` and lets go over `to`, which may be moved into sight by the page. */
async function drag(phone: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const session = await phone.context().newCDPSession(phone);
  const centre = async (of: Locator) => {
    const box = (await of.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at ? [at] : [],
    });
  const start = await centre(from);
  const { width, height } = phone.viewportSize()!;
  await touch('touchStart', start);
  let at = start;
  for (let step = 0; step < 200; step++) {
    const end = await centre(to);
    // Held at the edge, the page brings the place there.
    const goal = {
      x: Math.max(5, Math.min(width - 5, end.x)),
      y: Math.max(end.y > at.y ? 5 : 90, Math.min(height - 90, end.y)),
    };
    at = { x: at.x + (goal.x - at.x) / 3, y: at.y + (goal.y - at.y) / 3 };
    await touch('touchMove', at);
    if (Math.abs(at.x - end.x) < 4 && Math.abs(at.y - end.y) < 4) break;
    await phone.waitForTimeout(20);
  }
  await touch('touchEnd');
  await session.detach();
}

test('things are paired and sorted by dragging in a game', async ({ browser, page }) => {
  test.setTimeout(240_000);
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
  const board = anna.locator('app-drag-board');
  const thing = (name: string) => board.locator('.thing:not(.room)', { hasText: name });
  const goal = (name: string) => board.locator('.goal', { hasText: name });
  // What is in a place: a pair's slot also holds unseen copies, which give it its height.
  const slot = (name: string) => goal(name).locator('.slot > .thing:not(.room)');
  await expect(thing('Oslo')).toBeVisible({ timeout: 10_000 });
  await anna.waitForTimeout(500);
  await shot(anna, 'pairs-open-360');
  await shot(page, 'pairs-open-board-1920');

  // A finger drags one, and a press right after counts.
  await drag(anna, thing('Oslo'), goal('Norway'));
  await thing('Lisbon').tap();
  // No finger is quicker to the place than this.
  await anna.waitForTimeout(200);
  await goal('Portugal').locator('.aim').tap();
  await expect(slot('Norway')).toContainText('Oslo');
  await expect(slot('Portugal')).toContainText('Lisbon');
  await drag(anna, thing('Vienna'), goal('Slovenia'));
  await expect(slot('Slovenia')).toContainText('Vienna');
  await expect(send).toContainText('3 of 6');

  // The draft comes back after a reload.
  await anna.waitForTimeout(1500);
  await anna.reload();
  await expect(slot('Slovenia')).toContainText('Vienna');
  await drag(anna, thing('Ljubljana'), goal('Slovenia'));
  await expect(slot('Slovenia')).toContainText('Ljubljana');
  await shot(anna, 'pairs-placed-360');
  await send.tap();
  // Some are missing: it is asked about.
  await send.tap();

  // Bo uses the keyboard, and lets the time run out.
  const his = bo.locator('app-drag-board');
  await his.locator('.pool .thing', { hasText: 'Dublin' }).press('Enter');
  await his.locator('.goal', { hasText: 'Ireland' }).locator('.aim').press('Enter');
  await expect(
    his.locator('.goal', { hasText: 'Ireland' }).locator('.slot > .thing:not(.room)'),
  ).toContainText('Dublin');
  await page.waitForTimeout(1500);

  await expect(board).toContainText('Missed', { timeout: 90_000 });
  await expect(goal('Norway')).toContainText('Right');
  await expect(goal('Portugal')).toContainText('+100');
  await expect(his.locator('.goal', { hasText: 'Ireland' })).toContainText('+100');
  await shot(anna, 'pairs-closed-360');
  await shot(bo, 'pairs-closed-390');
  await expect(page.locator('app-drag-board')).toContainText('of 2');
  await shot(page, 'pairs-closed-board-1920');

  await page.getByRole('button', { name: 'Show the leaderboard' }).click();
  await page.getByRole('button', { name: 'Next question' }).click();
  await expect(thing('Seahorse')).toBeVisible({ timeout: 15_000 });
  await anna.waitForTimeout(500);
  await shot(anna, 'sort-open-360');
  await shot(page, 'sort-open-board-1920');
  for (const [name, group] of [
    ['Whale', 'Mammals'],
    ['Seahorse', 'Fish'],
    ['Eagle', 'Birds'],
  ]) {
    await drag(anna, board.locator('.pool .thing', { hasText: name }), goal(group));
    await expect(goal(group)).toContainText(name);
  }
  // A press on what lies in a place is a press on the place.
  await thing('Bat').tap();
  await anna.waitForTimeout(200);
  await slot('Birds').tap();
  await expect(slot('Birds')).toHaveCount(2);
  await shot(anna, 'sort-placed-360');
  // The clue comes while things are being sorted: what was placed stays, and nothing moves.
  const top = async () => Math.round((await goal('Fish').boundingBox())!.y);
  const before = await top();
  await page.getByRole('button', { name: 'Next clue' }).click();
  await expect(anna.getByText('Some of them lay eggs.')).toBeVisible();
  expect(await top()).toBe(before);
  await expect(slot('Birds')).toHaveCount(2);
  await shot(anna, 'sort-clue-360');
  await send.tap();
  await send.tap();

  await expect(board).toContainText('Missed', { timeout: 90_000 });
  await expect(goal('Mammals')).toContainText('Wrong: you put it in Birds');
  await anna.evaluate(() => document.querySelector('app-drag-board .goals')!.scrollIntoView());
  await shot(anna, 'sort-closed-360');
  // Bo left this one alone.
  await expect(page.locator('app-drag-board')).toContainText('of 1');
  await shot(page, 'sort-closed-board-1920');

  await anna.context().close();
  await bo.context().close();
});
