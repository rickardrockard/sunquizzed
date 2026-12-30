import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

// Dragging in the studio's preview of a phone, which is drawn smaller than it is: with a real
// mouse and a real finger, in questions that are finished and in ones that are not yet.

let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Studio drag ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

async function start(page: Page, width: number, height: number, suggestion: RegExp) {
  await page.setViewportSize({ width, height });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: suggestion }).click();
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

const middle = async (of: Locator) => {
  const box = (await of.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function mouseDrag(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const start = await middle(from);
  const end = await middle(to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 12 });
  await page.mouse.up();
}

const boxes = (page: Page) => page.getByRole('textbox', { name: 'Write your question or a text' });
const thing = (page: Page, number: number) =>
  page.getByRole('textbox', { name: `Thing ${number}`, exact: true });
const phone = (page: Page) => page.locator('app-studio-preview .mob');
const waiting = (page: Page, name: string) =>
  phone(page).locator('.pool button.thing', { hasText: name });
const slot = (page: Page, n: number) => phone(page).locator('.goal').nth(n).locator('.slot');
const inPlace = (page: Page, n: number) => slot(page, n).locator('button.thing');

for (const [width, height] of [
  [1366, 768],
  [1920, 1200],
]) {
  test(`pairs and sorting are dragged in the preview, ${width}x${height}`, async ({ page }) => {
    await start(page, width, height, /Make pairs/);

    // Half built: no places are written, and the drag stays all the same.
    await thing(page, 1).fill('Stockholm');
    await thing(page, 2).fill('Oslo');
    const before = (await phone(page).locator('.frame').boundingBox())!.y;
    await mouseDrag(page, waiting(page, 'Oslo'), slot(page, 1));
    await expect(inPlace(page, 1)).toHaveText('Oslo');
    await expect(phone(page).locator('.bottom')).toContainText('First:');
    expect((await phone(page).locator('.frame').boundingBox())!.y).toBe(before);
    await shot(page, `half-${width}`);

    for (const [i, name] of ['Sweden', 'Norway', 'Finland'].entries()) {
      await boxes(page)
        .nth(i + 1)
        .fill(name);
    }
    await thing(page, 3).fill('Helsinki');
    await mouseDrag(page, waiting(page, 'Oslo'), slot(page, 1));
    await expect(inPlace(page, 1)).toHaveText('Oslo');
    // The thing, and then the place.
    await waiting(page, 'Stockholm').click();
    await phone(page).getByRole('button', { name: 'Put in Sweden' }).click();
    await expect(inPlace(page, 0)).toHaveText('Stockholm');
    await mouseDrag(page, inPlace(page, 1), slot(page, 2));
    await expect(inPlace(page, 2)).toHaveText('Oslo');

    // To sorting: the places become the groups, and nothing is left over or unnamed.
    await page.getByRole('button', { name: 'sort', exact: true }).click();
    await expect(page.getByText('The question is ready.')).toBeVisible();
    await expect(phone(page).locator('.goal .name')).toHaveText(['Sweden', 'Norway', 'Finland']);
    await mouseDrag(page, waiting(page, 'Oslo'), slot(page, 0));
    await mouseDrag(page, waiting(page, 'Helsinki'), slot(page, 0));
    await expect(inPlace(page, 0)).toHaveCount(2);
    await shot(page, `sort-${width}`);
    // And back.
    await page.getByRole('button', { name: 'match pairs' }).click();
    await expect(page.getByText('The question is ready.')).toBeVisible();
    await expect(phone(page).locator('.goal .name')).toHaveText(['Sweden', 'Norway', 'Finland']);
    await mouseDrag(page, waiting(page, 'Oslo'), slot(page, 1));
    await expect(inPlace(page, 1)).toHaveText('Oslo');
  });
}

test('a place below what the preview shows is reached, and more pairs cannot be sorted', async ({
  page,
  request,
}) => {
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  const text = (id: string, words: string) => ({ id, block: 'text', text: words });
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 2,
      maxPoints: 100,
      design: {
        rows: [
          [{ id: 'a1', blocks: [text('q', 'Which city is where?')] }],
          [
            { id: 'a2', blocks: eight.map((i) => text(`l${i}`, `Country ${i}`)) },
            { id: 'a3', blocks: eight.map((i) => text(`r${i}`, `City ${i}`)) },
          ],
        ],
        asks: [
          {
            id: 'k1',
            do: 'drag',
            blocks: eight.map((i) => `r${i}`),
            to: eight.map((i) => `l${i}`),
            right: Object.fromEntries(eight.map((i) => [`r${i}`, `l${i}`])),
          },
        ],
      },
    },
  });
  expect(added.status()).toBe(201);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Edit question 1' }).click();

  const sort = page.getByRole('button', { name: 'sort', exact: true });
  await expect(sort).toHaveAttribute('aria-disabled', 'true');
  await expect(sort).toContainText('at most three groups');

  const port = phone(page).locator('.main');
  const from = await middle(waiting(page, 'City 8'));
  const view = (await port.boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, view.y + view.height - 10, { steps: 8 });
  // Held at the edge, the phone scrolls.
  await expect
    .poll(() => port.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(2);
  const to = await middle(slot(page, 7));
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await expect(inPlace(page, 7)).toHaveText('City 8');
});

test('a finger drags in the preview of a narrow screen', async ({ browser, asHost }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    locale: 'en-US',
  });
  await asHost(context);
  const page = await context.newPage();
  await start(page, 390, 844, /Make pairs/);
  await thing(page, 1).fill('Oslo');
  await boxes(page).nth(2).fill('Norway');
  await page.getByRole('button', { name: 'Phone', exact: true }).click();
  await waiting(page, 'Oslo').scrollIntoViewIfNeeded();
  const session = await context.newCDPSession(page);
  const start_ = await middle(waiting(page, 'Oslo'));
  const end = await middle(slot(page, 1));
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  await touch('touchStart', start_);
  for (let step = 1; step <= 10; step++) {
    await touch('touchMove', {
      x: start_.x + ((end.x - start_.x) * step) / 10,
      y: start_.y + ((end.y - start_.y) * step) / 10,
    });
  }
  await touch('touchEnd');
  await expect(inPlace(page, 1)).toHaveText('Oslo');
  await shot(page, 'finger-390');
  await context.close();
});

test('a scale and a map take what is done in an unfinished question', async ({ page }) => {
  await start(page, 1366, 768, /Place on a scale/);
  await thing(page, 1).fill('Moon landing');
  await thing(page, 2).fill('Sputnik');
  const held = phone(page).locator('app-scale-line .held .thing');
  const line = phone(page).locator('app-scale-line .line');
  await mouseDrag(page, held, line);
  const placed = phone(page).locator('app-scale-line .placed');
  await expect(placed).toHaveCount(1);
  // And it is dragged on, to another place.
  const before = (await middle(placed)).y;
  const to = await middle(line);
  await page.mouse.move(...(Object.values(await middle(placed)) as [number, number]));
  await page.mouse.down();
  await page.mouse.move(to.x, to.y - 100, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await middle(placed)).y).toBeLessThan(before - 50);
  await expect(phone(page).locator('.bottom')).toContainText('First:');
  await shot(page, 'scale-1366');

  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: /Pin on the map/ }).click();
  const map = phone(page).locator('app-map canvas');
  await expect(map).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(phone(page).locator('.bottom')).toContainText('First:');
  const still = (await map.boundingBox())!;
  await map.click({ position: { x: 150, y: 200 } });
  // The pin goes where the press was, and the map stays.
  await page.waitForTimeout(500);
  expect(await map.boundingBox()).toEqual(still);
  await shot(page, 'pin-1366');
});
