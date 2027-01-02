import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';
import { join } from '../live-game';
import { brokenWords } from '../words';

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
  const send = phone.getByRole('button', { name: /^(Send|Answer first)/ });
  await expect(send).toHaveText('Answer first (0 of 3)');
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
  await expect(send).toHaveText('Send answer (3 of 3)');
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

test('a word that lacks less than a pixel is not broken', async ({ browser, page, request }) => {
  // Groups without names, of which one answer can be picked: "Stockholm" then has all but a part
  // of a pixel of its room two by two, on a phone of 320.
  const { version, questions } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const { id } = questions[0];
  const cities = ['Oslo', 'Bergen', 'Stockholm', 'Malmö'];
  const changed = await request.put(`/api/quizzes/${quiz}/questions/${id}?version=${version}`, {
    data: {
      id,
      timeLimitSeconds: 90,
      readingTimeSeconds: 2,
      maxPoints: 1000,
      design: {
        rows: [
          row('a1', text('q', 'Which country and capital?')),
          row('a2', text('b1', 'Norway'), text('b2', 'Sweden')),
          row('a3', ...cities.map((name, i) => text(`c${i}`, name))),
        ],
        asks: [
          { id: 'k1', do: 'click', blocks: ['b1', 'b2'], pick: 'one', right: ['b1'] },
          { id: 'k2', do: 'click', blocks: ['c0', 'c1', 'c2', 'c3'], pick: 'one', right: ['c0'] },
        ],
      },
    },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  const game = await (await request.post('/api/games', { data: { quizId: quiz } })).json();
  await page.goto(`/host/${game.pin}`);
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${game.pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, 'Anna');
  await page.getByRole('button', { name: 'Start the game' }).click();
  await expect(phone.getByRole('button', { name: /Stockholm/ })).toBeVisible({ timeout: 10_000 });
  expect(await brokenWords(phone.locator('app-design-view .dc .d-words'))).toEqual([]);
  await context.close();
});

test('a language without spaces breaks between letters, and stays two by two', async ({
  browser,
  page,
  request,
}) => {
  const { version, questions } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const { id } = questions[0];
  // Each on two lines of a card of a phone of 320.
  const answers = ['東京は日本の首都であり最大の都市', '大阪は西日本で最も大きな都市です'];
  const changed = await request.put(`/api/quizzes/${quiz}/questions/${id}?version=${version}`, {
    data: {
      id,
      timeLimitSeconds: 90,
      readingTimeSeconds: 2,
      maxPoints: 1000,
      design: {
        rows: [
          row('a1', text('q', 'どちら?')),
          row('a2', ...answers.map((words, i) => text(`b${i}`, words))),
          row('a3', text('c0', 'はい'), text('c1', 'いいえ')),
        ],
        asks: [
          { id: 'k1', do: 'click', blocks: ['b0', 'b1'], pick: 'one', right: ['b0'] },
          { id: 'k2', do: 'click', blocks: ['c0', 'c1'], pick: 'one', right: ['c0'] },
        ],
      },
    },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  const game = await (await request.post('/api/games', { data: { quizId: quiz } })).json();
  await page.goto(`/host/${game.pin}`);
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${game.pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, 'Anna');
  await page.getByRole('button', { name: 'Start the game' }).click();
  const words = phone.locator('app-design-view .dc .d-words');
  await expect(words.first()).toHaveText(answers[0], { timeout: 10_000 });
  const boxes = await words.evaluateAll((all) =>
    all.map((each) => {
      const box = each.getBoundingClientRect();
      return { x: box.x, lines: box.height / parseFloat(getComputedStyle(each).lineHeight) };
    }),
  );
  expect(boxes[0].lines).toBeGreaterThan(1.5);
  expect(boxes[1].x).toBeGreaterThan(boxes[0].x);
  await context.close();
});

test('a group whose words have no room two by two stands one below the other', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(60_000);
  // Beside the group that fits: one that does not, on phones this narrow.
  const capitals = ['Oslo', 'Stockholm', 'Helsingfors', 'Köpenhamn'];
  const { version, questions } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const { id } = questions[0];
  const changed = await request.put(`/api/quizzes/${quiz}/questions/${id}?version=${version}`, {
    data: {
      id,
      timeLimitSeconds: 90,
      readingTimeSeconds: 2,
      maxPoints: 1000,
      design: {
        rows: [
          row('a1', text('q', 'Which country, which capital?')),
          row('a2', text('t1', 'Which country?')),
          row('a3', text('b1', 'Norway'), text('b2', 'Sweden')),
          row('a4', text('t2', 'Which capital?')),
          row('a5', ...capitals.map((name, i) => text(`c${i}`, name))),
        ],
        asks: [
          { id: 'k1', do: 'click', blocks: ['b1', 'b2'], pick: 'one', right: ['b1'] },
          { id: 'k2', do: 'click', blocks: ['c0', 'c1', 'c2', 'c3'], pick: 'many', right: ['c0'] },
        ],
      },
    },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  const game = await (await request.post('/api/games', { data: { quizId: quiz } })).json();
  await page.goto(`/host/${game.pin}`);
  const phones = [];
  for (const [width, nickname] of [
    [320, 'Anna'],
    [360, 'Bo'],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width, height: 568 },
      hasTouch: true,
      isMobile: true,
    });
    const phone = await context.newPage();
    await phone.goto(`/play/${game.pin}`);
    await phone.getByLabel('Nickname').fill(nickname);
    await phone.getByRole('button', { name: 'Join', exact: true }).click();
    await expectJoined(phone, nickname);
    phones.push(phone);
  }
  await join(request, game.pin, 'Cleo');
  await page.getByRole('button', { name: 'Start the game' }).click();

  const shown = async (phone: Page) => {
    expect(await brokenWords(phone.locator('app-design-view .dc .d-words'))).toEqual([]);
    const lefts = async (group: string) =>
      new Set(
        await phone
          .getByRole('group', { name: group })
          .locator('.dc')
          .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().left)),
      ).size;
    expect(await lefts('Which country?')).toBe(2);
  };
  const places = (phone: Page) =>
    phone.locator('app-design-view .dc').evaluateAll((cards) =>
      cards.map((card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        return [x + scrollX, y + scrollY, width, height].map(Math.round).join(' ');
      }),
    );
  for (const phone of phones) {
    const first = phone.getByRole('button', { name: /Oslo/ });
    await expect(first).toBeVisible({ timeout: 10_000 });
    await shown(phone);
    const before = await places(phone);
    await expect(async () => {
      await first.click();
      await expect(first).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    expect(await places(phone)).toEqual(before);
    await phone.getByRole('button', { name: /Norway/ }).click();
    // The button may take no press for a moment.
    await expect(async () => {
      await phone.getByRole('button', { name: 'Send answer (2 of 2)' }).click({ timeout: 500 });
      await expect(phone.getByText('Your answer has arrived.')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await shown(phone);
  }
  await page.getByRole('button', { name: 'End question now' }).click({ delay: 900 });
  for (const phone of phones) {
    await expect(phone.getByText(/Correct answer/).first()).toBeVisible();
    await shown(phone);
    await phone.context().close();
  }

  const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
  await context.addCookies((await request.storageState()).cookies);
  const practice = await context.newPage();
  await practice.goto(`/quizzes/${quiz}/practice`);
  await expect(practice.getByRole('button', { name: /Oslo/ })).toBeVisible();
  await shown(practice);
  await context.close();
});
