import { randomUUID } from 'node:crypto';
import {
  expect,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { test } from '../host';

/**
 * A leaderboard with more players than fit, who all share first place: it scrolls, on the big
 * screen and on phones, while the host's buttons stay in view.
 */

const PICK_ONE = '5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25';
const FREE_TEXT = 'c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634';
const PLAYERS = 200;
/** As long as a nickname may be, without a place to break it. */
const LONG = 'W'.repeat(20);

let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Board ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
});

/** Two questions, so that a leaderboard is shown between them. */
async function addQuestions(
  request: APIRequestContext,
  typeId: string,
  input: object,
  scoring: object,
) {
  for (let added = 0; added < 2; added++) {
    const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
    const response = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        typeId,
        timing: 'none',
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        content: [{ text: 'Capital of Norway?' }],
        input,
        scoring,
      },
    });
    expect(response.status()).toBe(201);
  }
}

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

/** A game in which everyone has answered the first question rightly. */
async function playOne(request: APIRequestContext) {
  const created = await request.post('/api/games', { data: { quizId: quiz } });
  const { pin, token } = await created.json();
  const players: string[] = [];
  for (let i = 0; i < PLAYERS; i++) {
    const nickname = i === PLAYERS - 1 ? LONG : `Player ${i + 1}`;
    const joined = await request.post(`/api/games/${pin}/players`, {
      data: { joinId: randomUUID(), nickname },
    });
    expect(joined.status()).toBe(201);
    players.push((await joined.json()).token);
  }
  const advance = async (state: string, questionNumber: number) => {
    const headers = { 'Game-Token': token };
    const data = { state, questionNumber };
    const advanced = await request.post(`/api/games/${pin}/advance`, {
      data,
      headers,
    });
    expect(advanced.status()).toBe(204);
  };
  const answer = async (questionNumber: number) => {
    const data = { questionNumber, answer: { selected: ['a'] } };
    await Promise.all(
      players.map(async (player) => {
        const headers = { 'Game-Token': player };
        const sent = await request.post(`/api/games/${pin}/answers`, {
          data,
          headers,
        });
        expect(sent.status()).toBe(204);
      }),
    );
  };
  await advance('LOBBY', 0);
  await answer(1);
  return { pin, token, players, advance, answer };
}

async function screen(
  browser: Browser,
  path: string,
  key: string,
  token: string,
  size: { width: number; height: number; touch?: boolean },
) {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: { width: size.width, height: size.height },
    hasTouch: size.touch,
    isMobile: size.touch,
  });
  const page = await context.newPage();
  await page.addInitScript(
    ([name, value]) => localStorage.setItem(name, value),
    [`sunquizzed.token.${key}`, token],
  );
  await page.goto(path);
  return { context, page };
}

const list = (page: Page) => page.locator('app-standings .roll');
const scrolledTo = (roll: Locator) => roll.evaluate((box) => box.scrollTop);
/** Whether the row is wholly within the list that scrolls. */
const inList = (row: Locator) =>
  row.evaluate((li) => {
    const { top, bottom } = li.getBoundingClientRect();
    const box = li.closest('.roll')!.getBoundingClientRect();
    return top >= box.top - 1 && bottom <= box.bottom + 1;
  });
const sideways = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('html, main, app-standings .roll')].some(
      (box) => box.scrollWidth > box.clientWidth,
    ),
  );

async function expectScrollingList(page: Page, footer: Locator) {
  await expect(page.locator('app-standings li')).toHaveCount(PLAYERS);
  await expect(page.getByText(`Scroll to see all ${PLAYERS} players.`)).toBeVisible();
  await expect(page.locator('app-standings li app-medal')).toHaveCount(PLAYERS);
  await expect(footer).toBeInViewport({ ratio: 1 });
  expect(await sideways(page)).toBe(false);
}

test('200 who share first place scroll, and the host’s buttons stay in view', async ({
  browser,
  request,
}) => {
  test.slow();
  const options = ['Oslo', 'Bergen'].map((text, i) => ({ id: 'ab'[i], text }));
  await addQuestions(request, PICK_ONE, { options }, { correct: ['a'] });
  const game = await playOne(request);
  const big = await screen(browser, `/host/${game.pin}`, `host.${game.pin}`, game.token, {
    width: 1280,
    height: 720,
  });
  const small = await screen(browser, `/host/${game.pin}`, `host.${game.pin}`, game.token, {
    width: 320,
    height: 568,
    touch: true,
  });
  // The last to join, whose row is at the end.
  const phone = await screen(
    browser,
    `/play/${game.pin}`,
    `player.${game.pin}`,
    game.players[PLAYERS - 1],
    { width: 320, height: 568, touch: true },
  );

  await test.step('between two questions', async () => {
    await game.advance('QUESTION_CLOSED', 1);
    for (const { page } of [big, small]) {
      await expectScrollingList(page, page.getByRole('button', { name: 'Next question' }));
    }

    const roll = list(big.page);
    const last = big.page.locator('app-standings li').last();
    // The keys reach the list with nothing focused, and the wheel as any list.
    await big.page.keyboard.press('End');
    await expect.poll(() => inList(last)).toBe(true);
    await big.page.keyboard.press('Home');
    await expect.poll(() => scrolledTo(roll)).toBe(0);
    await roll.hover();
    await big.page.mouse.wheel(0, 600);
    await expect.poll(() => scrolledTo(roll)).toBeGreaterThan(0);
    // With the focus on it, as after a Tab.
    await roll.focus();
    await big.page.keyboard.press('End');
    await expect.poll(() => inList(last)).toBe(true);
    await expect(big.page.getByRole('button', { name: 'Next question' })).toBeInViewport();
  });

  await test.step('a player sees their own row without searching', async () => {
    const own = phone.page.locator('app-standings li.own');
    await expect(own).toContainText(LONG);
    await expect(own).toContainText('You');
    expect(await inList(own)).toBe(true);
    expect(await sideways(phone.page)).toBe(false);
  });

  await test.step('at the end', async () => {
    await game.advance('LEADERBOARD', 1);
    await game.answer(2);
    await game.advance('QUESTION_CLOSED', 2);
    for (const { page } of [big, small]) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Result');
      await expectScrollingList(page, page.getByRole('link', { name: 'Your quizzes' }));
    }
    const own = phone.page.locator('app-standings li.own');
    await expect(phone.page.getByRole('heading', { level: 1 })).toHaveText('You won!');
    expect(await inList(own)).toBe(true);
    expect(await sideways(phone.page)).toBe(false);
  });

  for (const { context } of [big, small, phone]) {
    await context.close();
  }
});

test('a change of ruling leaves a scrolled list where the player has it', async ({
  browser,
  request,
}) => {
  await addQuestions(request, FREE_TEXT, {}, { accepted: ['Oslo'] });
  const created = await request.post('/api/games', { data: { quizId: quiz } });
  const { pin, token } = await created.json();
  const players: string[] = [];
  for (let i = 0; i < 40; i++) {
    const joined = await request.post(`/api/games/${pin}/players`, {
      data: { joinId: randomUUID(), nickname: `Player ${i + 1}` },
    });
    players.push((await joined.json()).token);
  }
  const host = async (command: string, data: object) => {
    const headers = { 'Game-Token': token };
    const done = await request.post(`/api/games/${pin}/${command}`, { data, headers });
    expect(done.status()).toBe(204);
  };
  const rule = (correct: boolean) =>
    host('rulings', { questionNumber: 1, rulings: [{ key: 'bergen', correct }] });
  await host('advance', { state: 'LOBBY', questionNumber: 0 });
  // The first ten to join: when they are wrong, they drop below the thirty others.
  for (const [i, player] of players.entries()) {
    const data = { questionNumber: 1, answer: { text: i < 10 ? 'Bergen' : 'Oslo' } };
    const headers = { 'Game-Token': player };
    const sent = await request.post(`/api/games/${pin}/answers`, { data, headers });
    expect(sent.status()).toBe(204);
  }
  await rule(true);
  await host('advance', { state: 'QUESTION_CLOSED', questionNumber: 1 });

  const phone = await screen(browser, `/play/${pin}`, `player.${pin}`, players[0], {
    width: 390,
    height: 844,
    touch: true,
  });
  const roll = list(phone.page);
  const first = phone.page.locator('app-standings .name .verbatim').first();
  await expect(first).toHaveText('Player 1');
  // Taken hold of, and then in the middle.
  await roll.tap();
  await roll.evaluate((box) => (box.scrollTop = 600));
  await expect.poll(() => scrolledTo(roll)).toBe(600);

  for (const correct of [false, true, false, true]) {
    await rule(correct);
    await expect(first).toHaveText(correct ? 'Player 1' : 'Player 11');
    expect(await scrolledTo(roll)).toBe(600);
  }
  await phone.context.close();
});
