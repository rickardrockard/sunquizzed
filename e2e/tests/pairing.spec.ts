import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';

// A host writes a pairing question and shows it on the big screen, where a player's answer is sent
// straight to the server. In the other test a player pairs on their own screen.

const PAIRING = '3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64';

const PAIRS = [
  ['Norway', 'Oslo'],
  ['Sweden', 'Stockholm'],
  ['Denmark', 'Copenhagen'],
  ['Finland', 'Helsinki'],
  ['Iceland', 'Reykjavík'],
  ['Estonia', 'Tallinn'],
];

/** A quiz of this run's own. Its game ends on its own. */
let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Pairing ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = { id: (await created.json()).id, title };
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

test('a host writes a pairing question and shows it on the big screen', async ({
  page: host,
  request,
}) => {
  await host.setViewportSize({ width: 1280, height: 720 });
  await host.goto(`/quizzes/${quiz.id}`);
  await host.getByRole('button', { name: 'Add question' }).click();
  await host.getByLabel('Question type').selectOption({ label: 'Match pairs' });
  await host.locator('#question-text').fill('Which capital belongs to which country?');
  for (const [i, [left, right]] of PAIRS.entries()) {
    if (i >= 2) {
      await host.getByRole('button', { name: 'Add pair' }).click();
    }
    await host.getByLabel(`Pair ${i + 1}, left`).fill(left);
    await host.getByLabel(`Pair ${i + 1}, right`).fill(right);
  }
  await host.locator('#question-reading').fill('0');
  await host.getByRole('button', { name: 'Save question' }).click();
  await expect(host.getByText('The question is saved.')).toBeVisible();

  await host.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  const joined = await request.post(`/api/games/${pin}/players`, {
    data: { joinId: randomUUID(), nickname: 'Anna' },
  });
  const { token } = await joined.json();
  await host.getByRole('button', { name: 'Start the game' }).click();

  const stored = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const { input, scoring } = stored.questions[0];
  const textOf = (list: { id: string; text: string }[]) => list.map(({ text }) => text);
  const board = host.locator('app-pairing-board');
  const fits = () =>
    host.locator('main').evaluate((main) => main.scrollHeight <= main.clientHeight);

  await expect(board.getByRole('list', { name: 'Left list' }).getByRole('listitem')).toHaveText(
    textOf(input.left),
  );
  await expect(board.getByRole('list', { name: 'Right list' }).getByRole('listitem')).toHaveText(
    textOf(input.right),
  );
  expect(await fits()).toBe(true);

  // One player answers all right, which closes the question.
  const answered = await request.post(`/api/games/${pin}/answers`, {
    headers: { 'Game-Token': token },
    data: { questionNumber: 1, answer: { pairs: scoring.pairs } },
  });
  expect(answered.status()).toBe(204);
  await expect(board.getByRole('listitem')).toHaveText(
    PAIRS.map(([left, right]) => new RegExp(`${left}.*${right}.*1`)),
  );
  expect(await fits()).toBe(true);
});

test('a player pairs by dragging, and sees which were right', async ({ browser, request }) => {
  const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=1`, {
    data: {
      id: randomUUID(),
      typeId: PAIRING,
      timeLimitSeconds: 120,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      content: [{ text: 'Which capital belongs to which country?' }],
      input: {
        left: PAIRS.map(([left], i) => ({ id: `l${i}`, text: left })),
        // The server sorts them by id, which leaves every one in the wrong row.
        right: PAIRS.map(([, right], i) => ({ id: `r${(i + 1) % PAIRS.length}`, text: right })),
      },
      scoring: {
        pairs: Object.fromEntries(PAIRS.map((_, i) => [`l${i}`, `r${(i + 1) % PAIRS.length}`])),
      },
    },
  });
  expect(added.status()).toBe(201);
  const { pin, token } = await (
    await request.post('/api/games', { data: { quizId: quiz.id } })
  ).json();

  const phone = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const player = await phone.newPage();
  await player.goto(`/play/${pin}`);
  await player.getByLabel('Nickname').fill('Anna');
  await player.getByRole('button', { name: 'Join' }).click();
  await expect(player.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
  const started = await request.post(`/api/games/${pin}/advance`, {
    headers: { 'Game-Token': token },
    data: { state: 'LOBBY', questionNumber: 0 },
  });
  expect(started.ok()).toBe(true);

  const items = player.locator('app-pairing-answer button');
  await expect(items).toHaveCount(PAIRS.length);
  // Options take no press for a moment after they appear.
  await player.waitForTimeout(500);

  /** Drags the item of one row onto another, which the page scrolls to if need be. */
  async function drag(from: number, to: number) {
    await items.nth(to).scrollIntoViewIfNeeded();
    await items.nth(from).hover();
    await player.mouse.down();
    const box = (await items.nth(to).boundingBox())!;
    await player.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await player.mouse.up();
  }

  // Each row gets its own in turn, from where it stands now.
  for (const [row, [, right]] of PAIRS.entries()) {
    const texts = await items.allInnerTexts();
    const from = texts.findIndex((text) => text.trim() === right);
    if (from !== row) {
      await drag(from, row);
      await expect(items.nth(row)).toHaveText(right);
    }
  }
  const right = PAIRS.map(([, text]) => text);
  await expect(items).toHaveText(right);

  await player.reload();
  await expect(items).toHaveText(right);
  await player.waitForTimeout(500);
  await player.getByRole('button', { name: 'Send answer' }).click();

  // The only player has answered, which closes the question.
  await expect(player.getByRole('heading', { name: 'Correct!' })).toBeVisible();
  await expect(player.locator('app-pairing-correct li')).toHaveText(
    PAIRS.map(([left, text]) => new RegExp(`${left}.*${text}`)),
  );
  await phone.close();
});
