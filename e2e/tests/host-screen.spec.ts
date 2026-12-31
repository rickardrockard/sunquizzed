import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { choice } from '../questions';

/**
 * Nothing on the host's screen moves when the options appear, or when the question closes, and
 * the options give up their growth where the screen would otherwise scroll.
 */

const QUESTION = 'Capital of Norway?';
/** Long enough for a second line, so that six options at their full size would not fit. */
const LONG_QUESTION = 'Which of these cities have been capitals of Norway?';

let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Host ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
});

async function addQuestion(
  request: APIRequestContext,
  multiple: boolean,
  text: string,
  answers: string[],
) {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      design: choice(text, answers, multiple ? ['a', 'b'] : ['a']),
    },
  });
  expect(added.status()).toBe(201);
}

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

/** The words of the question. */
const heading = (page: Page) => page.locator('.d-words').first();
const at = async (page: Page) => (await heading(page).boundingBox())!;
const boxes = async (page: Page) =>
  Promise.all((await page.locator('app-design-view .dc').all()).map((box) => box.boundingBox()));
/** How far the middle of the screen can be scrolled. */
const hidden = (page: Page) =>
  page.locator('main').evaluate((main) => main.scrollHeight - main.clientHeight);

/** A game of the quiz with one player, and its host's screen in each of the browsers. */
async function hostGame(
  browser: Browser,
  request: APIRequestContext,
  screens: { locale: string; width: number; height: number }[],
) {
  const created = await request.post('/api/games', { data: { quizId: quiz } });
  const { pin, token } = await created.json();
  const joined = await request.post(`/api/games/${pin}/players`, {
    data: { joinId: randomUUID(), nickname: 'Anna' },
  });
  expect(joined.status()).toBe(201);

  const hosts = [];
  for (const { locale, width, height } of screens) {
    const context = await browser.newContext({ locale, viewport: { width, height } });
    const page = await context.newPage();
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [`sunquizzed.token.host.${pin}`, token],
    );
    await page.goto(`/host/${pin}`);
    hosts.push({ context, page, wide: width > 800 });
  }
  const advance = async (state: string) => {
    const data = { state, questionNumber: state === 'LOBBY' ? 0 : 1 };
    const headers = { 'Game-Token': token };
    const advanced = await request.post(`/api/games/${pin}/advance`, { data, headers });
    expect(advanced.status()).toBe(204);
  };
  return { hosts, advance };
}

test('the question and the options keep their places, in both languages', async ({
  browser,
  request,
}) => {
  await addQuestion(request, false, QUESTION, ['Oslo', 'Bergen', 'Molde', 'Voss']);
  // Two laptops' browsers, where the options grow, and a narrow window of one column.
  const { hosts, advance } = await hostGame(browser, request, [
    { locale: 'en-US', width: 1366, height: 625 },
    { locale: 'sv-SE', width: 1366, height: 625 },
    { locale: 'en-US', width: 390, height: 800 },
  ]);
  await advance('LOBBY');

  const read = [];
  for (const { page } of hosts) {
    await expect(heading(page)).toHaveText(QUESTION);
    await expect(page.locator('app-answers-coming')).toBeVisible();
    read.push(await at(page));
  }
  const open = [];
  for (const [index, { page, wide }] of hosts.entries()) {
    await expect(page.locator('app-design-view .dc')).toHaveCount(4);
    expect(await at(page)).toEqual(read[index]);
    if (wide) {
      expect(await hidden(page)).toBe(0);
    }
    open.push(await boxes(page));
  }

  // The words of the options come when the time to read is over: only then can it be ended.
  for (const { page } of hosts) {
    await expect(page.locator('app-design-view .dc').first()).toContainText('Oslo');
  }
  await advance('QUESTION_OPEN');
  for (const [index, { context, page, wide }] of hosts.entries()) {
    await expect(page.locator('app-design-view .dc.d-right')).toHaveCount(1);
    expect(await at(page)).toEqual(read[index]);
    expect(await boxes(page)).toEqual(open[index]);
    if (wide) {
      expect(await hidden(page)).toBe(0);
    }
    await context.close();
  }
});

test('six options under a question of two lines do not make the screen scroll', async ({
  browser,
  request,
}) => {
  const cities = ['Oslo', 'Bergen', 'Trondheim', 'Stavanger', 'Tromsø', 'Kristiansand'];
  await addQuestion(request, true, LONG_QUESTION, cities);
  const { hosts, advance } = await hostGame(browser, request, [
    { locale: 'en-US', width: 1366, height: 657 },
    { locale: 'sv-SE', width: 1366, height: 657 },
  ]);
  await advance('LOBBY');

  for (const { page } of hosts) {
    await expect(page.locator('app-design-view .dc')).toHaveCount(6);
    // The words of the options come when the time to read is over.
    await expect(page.locator('app-design-view .dc').first()).toContainText('Oslo');
    // The options give up their size once they are there, which may take a moment.
    await expect.poll(() => hidden(page)).toBe(0);
  }
  await advance('QUESTION_OPEN');
  for (const { context, page } of hosts) {
    await expect(page.locator('app-design-view .dc.d-right')).toHaveCount(2);
    expect(await hidden(page)).toBe(0);
    await context.close();
  }
});
