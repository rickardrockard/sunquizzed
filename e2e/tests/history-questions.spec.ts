import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';
import { choice, typed } from '../questions';

const europe = { west: -12, south: 34, east: 35, north: 72 };
const norway = { lat: 60.5, lon: 8.5 };
const sweden = { lat: 62, lon: 15 };

/** Two maps, on each of which a country is to be found. */
const maps = {
  rows: [
    [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Norway, then Sweden' }] }],
    [
      { id: 'a2', blocks: [{ id: 'm', block: 'map', view: europe, layers: ['borders'] }] },
      { id: 'a3', blocks: [{ id: 'n', block: 'map', view: europe, layers: ['borders'] }] },
    ],
  ],
  asks: [
    { id: 'k1', do: 'pin', blocks: ['m'], right: { area: 'NO' } },
    { id: 'k2', do: 'pin', blocks: ['n'], right: { area: 'SE' } },
  ],
};

test('the host sees how each question went', async ({ page, request }) => {
  const title = `E2E Went ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const quiz = (await created.json()).id;
  const designs = [
    choice('Largest planet?', ['Jupiter', 'Mars', 'Venus']),
    typed('Capital of Norway?', ['Oslo']),
    maps,
    choice('Which is a prime?', ['21', '27', '31'], ['c']),
  ];
  for (const [index, design] of designs.entries()) {
    const added = await request.post(`/api/quizzes/${quiz}/questions?version=${index + 1}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 90,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        design,
      },
    });
    expect(added.status()).toBe(201);
  }

  // Played through the API: what is looked at is the history.
  const { pin, token } = await (await request.post('/api/games', { data: { quizId: quiz } })).json();
  const host = { 'Game-Token': token };
  const players: Record<string, string>[] = [];
  for (const nickname of ['Anna', 'Bo']) {
    const joined = await request.post(`/api/games/${pin}/players`, {
      data: { joinId: randomUUID(), nickname },
    });
    players.push({ 'Game-Token': (await joined.json()).token });
  }
  const advance = async (state: string, questionNumber: number) => {
    const data = { state, questionNumber };
    const sent = await request.post(`/api/games/${pin}/advance`, { data, headers: host });
    expect(sent.status()).toBe(204);
  };
  const answers = [
    [{ k1: ['a'] }, { k1: ['b'] }],
    [{ k1: 'Christiania' }, { k1: 'Bergen' }],
    [
      { k1: norway, k2: sweden },
      { k1: norway, k2: norway },
    ],
    [{ k1: ['a'] }, { k1: ['b'] }],
  ];
  await advance('LOBBY', 0);
  for (const [index, both] of answers.entries()) {
    const questionNumber = index + 1;
    for (const [player, answer] of both.entries()) {
      const sent = await request.post(`/api/games/${pin}/answers`, {
        data: { questionNumber, answer },
        headers: players[player],
      });
      expect(sent.status()).toBe(204);
    }
    if (questionNumber === 2) {
      const rulings = [
        { ask: 'k1', key: 'christiania', correct: true },
        { ask: 'k1', key: 'bergen', correct: false },
      ];
      const ruled = await request.post(`/api/games/${pin}/rulings`, {
        data: { questionNumber, rulings },
        headers: host,
      });
      expect(ruled.status()).toBe(204);
    }
    await advance('QUESTION_CLOSED', questionNumber);
    if (questionNumber < answers.length) {
      await advance('LEADERBOARD', questionNumber);
    }
  }
  expect((await request.post(`/api/games/${pin}/finish`, { headers: host })).status()).toBe(204);

  // The results are saved a moment after the end.
  await expect
    .poll(async () => JSON.stringify(await (await request.get('/api/results/hosted')).json()))
    .toContain(title);

  await page.goto('/history/hosted');
  await page.getByRole('link', { name: title }).click();
  const rows = page.locator('.questions > li');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText('1. Largest planet?');
  await expect(rows.nth(0)).toContainText('1 of 2 had it right');
  await expect(rows.nth(1)).toContainText('1 of 2 had it right');
  await expect(rows.nth(2)).toContainText('75% right on average');
  await expect(rows.nth(3)).toContainText('0 of 2 had it right');

  await expect(page.locator('.questions app-design-view')).toHaveCount(0);
  for (const row of await rows.all()) {
    await row.locator('summary').click();
  }
  await expect(rows.nth(0).locator('.d-right')).toContainText('Jupiter');
  // Also what the host accepted while the game was on.
  await expect(rows.nth(1)).toContainText('Oslo, Christiania');
  await expect(rows.nth(1)).not.toContainText('No answer');
  await expect(rows.nth(2).locator('app-map')).toHaveCount(2);

  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  await request.delete(`/api/quizzes/${quiz}?version=${version}`);
});
