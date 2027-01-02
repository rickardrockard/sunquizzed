import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { sound, upload } from '../media';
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
  // With clues, `step` names the one that is shown.
  const advance = async (state: string, step?: number) => {
    const data = { state, questionNumber: state === 'LOBBY' ? 0 : 1, step };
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

/** A question with three named fields, the last for a number, under a sound if one is given. */
function song(file?: string) {
  const names = ['Artist', 'Låtens titel', 'År'];
  const rows: object[][] = [
    [{ id: 'a0', blocks: [{ id: 'q', block: 'text', text: 'Vilken låt?' }] }],
  ];
  if (file) {
    rows.push([{ id: 'a1', blocks: [{ id: 's', block: 'media', file }] }]);
  }
  for (const [i, text] of names.entries()) {
    const field = { id: `f${i}`, block: 'field', number: i === 2 };
    rows.push([{ id: `r${i}`, blocks: [{ id: `n${i}`, block: 'text', text }, field] }]);
  }
  const asks = names.map((_, i) => ({
    id: `k${i}`,
    do: 'type',
    blocks: [`f${i}`],
    right: i === 2 ? { value: 1974, full: 0, none: 10 } : { texts: ['Abba'] },
  }));
  return { rows, asks };
}

for (const heard of [false, true]) {
  test(`three named fields ${heard ? 'under a sound ' : ''}are read across a room`, async ({
    browser,
    request,
    baseURL,
  }) => {
    const file = heard
      ? (await (await upload(request, baseURL!, sound(200))).json()).name
      : undefined;
    const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
    const added = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        design: song(file),
      },
    });
    expect(added.status()).toBe(201);
    const { hosts, advance } = await hostGame(browser, request, [
      { locale: 'sv-SE', width: 1920, height: 1080 },
      { locale: 'sv-SE', width: 1280, height: 720 },
    ]);
    const pin = hosts[0].page.url().split('/').at(-1);
    // A second player, who answers the year: the nearest is then told once closed.
    const joined = await request.post(`/api/games/${pin}/players`, {
      data: { joinId: randomUUID(), nickname: 'Bo' },
    });
    expect(joined.status()).toBe(201);
    const player: string = (await joined.json()).token;
    await advance('LOBBY');

    const sizes = (page: Page) =>
      page
        .locator('app-design-view .d-words')
        .evaluateAll((all) => all.map((text) => parseFloat(getComputedStyle(text).fontSize)));
    const read = async (page: Page, width: number) => {
      const share = width / 1920;
      // The texts take their size once all is there, which may take a moment.
      await expect(async () => {
        const [question, ...names] = await sizes(page);
        expect(names).toHaveLength(3);
        expect(question).toBeGreaterThanOrEqual(40 * share);
        for (const name of names) {
          expect(name).toBeGreaterThanOrEqual(28 * share);
        }
        expect(await hidden(page)).toBe(0);
        const view = page.locator('app-design-view .d');
        expect(await view.evaluate((all) => all.scrollHeight - all.clientHeight)).toBe(0);
      }).toPass();
      return sizes(page);
    };
    const open = [];
    for (const { page } of hosts) {
      await expect(page.locator('app-design-field')).toHaveCount(3);
      open.push(await read(page, page.viewportSize()!.width));
    }

    // Closed, with what is right and the nearest answer under the fields: the same sizes, and the
    // room for that line was there.
    const answered = await request.post(`/api/games/${pin}/answers`, {
      data: { questionNumber: 1, answer: { k2: 1980 } },
      headers: { 'Game-Token': player },
    });
    expect(answered.status()).toBe(204);
    await advance('QUESTION_OPEN');
    for (const [index, { context, page }] of hosts.entries()) {
      await expect(page.locator('.d-nearest')).toContainText('Bo');
      expect(await read(page, page.viewportSize()!.width)).toEqual(open[index]);
      await context.close();
    }
  });
}

test('every right answer stays in view, however long, also as the host rules more', async ({
  browser,
  request,
  baseURL,
}) => {
  const file = (await (await upload(request, baseURL!, sound(200))).json()).name;
  // Four named fields under a sound: one accepts six names, and each is shown once closed.
  const writers = [
    'Björn Ulvaeus',
    'Benny Andersson',
    'Björn och Benny',
    'Benny och Björn',
    'Ulvaeus och Andersson',
    'Andersson och Ulvaeus',
  ];
  const fields = [
    { name: 'Artist', texts: ['Abba'] },
    { name: 'Låtens titel', texts: ['Dancing Queen'] },
    { name: 'Låtskrivare', texts: writers },
    { name: 'Album', texts: ['Arrival'] },
  ];
  const design = {
    rows: [
      [{ id: 'a', blocks: [{ id: 'q', block: 'text', text: 'Vilken låt är det?' }] }],
      [{ id: 'b', blocks: [{ id: 's', block: 'media', file }] }],
      ...fields.map(({ name }, i) => [
        {
          id: `r${i}`,
          blocks: [
            { id: `n${i}`, block: 'text', text: name },
            { id: `f${i}`, block: 'field' },
          ],
        },
      ]),
    ],
    asks: fields.map(({ texts }, i) => ({
      id: `k${i}`,
      do: 'type',
      blocks: [`f${i}`],
      right: { texts },
    })),
  };
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design,
    },
  });
  expect(added.status()).toBe(201);
  const created = await request.post('/api/games', { data: { quizId: quiz } });
  const { pin, token } = await created.json();
  const headers = { 'Game-Token': token };
  const players: string[] = [];
  for (const nickname of ['Anna', 'Bo', 'Cy']) {
    const joined = await request.post(`/api/games/${pin}/players`, {
      data: { joinId: randomUUID(), nickname },
    });
    expect(joined.status()).toBe(201);
    players.push((await joined.json()).token);
  }
  const pages: Page[] = [];
  for (const [width, height] of [
    [1920, 1080],
    [1280, 720],
  ]) {
    const context = await browser.newContext({ locale: 'sv-SE', viewport: { width, height } });
    const page = await context.newPage();
    await page.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [`sunquizzed.token.host.${pin}`, token],
    );
    await page.goto(`/host/${pin}`);
    pages.push(page);
  }
  const advance = async (state: string, questionNumber: number) => {
    const advanced = await request.post(`/api/games/${pin}/advance`, {
      data: { state, questionNumber },
      headers,
    });
    expect(advanced.status()).toBe(204);
  };
  await advance('LOBBY', 0);
  for (const page of pages) {
    await expect(page.locator('app-design-field')).toHaveCount(4);
  }
  const misspelled = ['Dansing Queen', 'Dancin Queen, the song from the album Arrival'];
  for (const [i, player] of players.slice(0, misspelled.length).entries()) {
    const answered = await request.post(`/api/games/${pin}/answers`, {
      data: { questionNumber: 1, answer: { k1: misspelled[i] } },
      headers: { 'Game-Token': player },
    });
    expect(answered.status()).toBe(204);
  }

  const inView = async (title: RegExp) => {
    for (const page of pages) {
      const right = page.locator('app-design-view .d-answer.d-right');
      await expect(right).toHaveCount(4);
      await expect(right.nth(1)).toContainText(title);
      for (const answer of await right.all()) {
        await expect(answer).toBeInViewport({ ratio: 1 });
      }
      const view = page.locator('app-design-view .d');
      await expect.poll(() => view.evaluate((all) => all.scrollHeight - all.clientHeight)).toBe(0);
    }
  };
  await advance('QUESTION_OPEN', 1);
  await inView(/Dancing Queen/);
  // One ruling after another, each adding to what is shown.
  for (const [i, text] of misspelled.entries()) {
    const ruled = await request.post(`/api/games/${pin}/rulings`, {
      data: { questionNumber: 1, rulings: [{ ask: 'k1', key: text.toLowerCase(), correct: true }] },
      headers,
    });
    expect(ruled.status()).toBe(204);
    await inView(new RegExp(misspelled[i], 'i'));
  }
  for (const page of pages) {
    await page.context().close();
  }
});

test('picture answers keep their size under two flags, one of them a clue', async ({
  browser,
  request,
}) => {
  const { flags } = await (await request.get('/api/flags')).json();
  const flag = (id: string, country: string, more = {}) => ({
    id,
    block: 'media',
    kind: 'flag',
    file: (flags as { country: string; file: string }[]).find((each) => each.country === country)!
      .file,
    ...more,
  });
  const design = {
    rows: [
      [
        {
          id: 'a1',
          blocks: [
            { id: 'q', block: 'text', text: QUESTION },
            flag('f1', 'QA'),
            flag('f2', 'NP', { step: 2 }),
          ],
        },
      ],
      [{ id: 'a2', blocks: [flag('a', 'JP'), flag('b', 'CH'), flag('c', 'AU'), flag('d', 'NZ')] }],
    ],
    asks: [{ id: 'k1', do: 'click', blocks: ['a', 'b', 'c', 'd'], pick: 'one', right: ['a'] }],
    stepPoints: [500],
  };
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design,
    },
  });
  expect(added.status(), await added.text()).toBe(201);
  const { hosts, advance } = await hostGame(browser, request, [
    { locale: 'en-US', width: 1280, height: 720 },
    { locale: 'en-US', width: 1366, height: 625 },
    { locale: 'en-US', width: 1920, height: 1080 },
  ]);
  await advance('LOBBY');

  /** What is on the screen: the answers, the flags to look at, and what lies on what. */
  const seen = (page: Page) =>
    page.locator('app-design-view .ds').evaluate((view) => {
      const boxes = (selector: string) =>
        [...view.querySelectorAll(selector)].map((each) => {
          const { x, y, width, height } = each.getBoundingClientRect();
          return { x, y, width, height };
        });
      const cards = boxes('.dc');
      const looked = boxes('.di:not(.dc) .frame');
      const all = [...cards, ...looked, ...boxes('.di:not(.dc) .d-words')];
      return {
        cards,
        looked,
        answers: boxes('.dc .frame'),
        text: parseFloat(getComputedStyle(view.querySelector('.d-words')!).fontSize),
        cut: view.scrollHeight - view.clientHeight,
        overlapping: all.filter((a, i) =>
          all.some(
            (b, j) =>
              j > i &&
              Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 &&
              Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1,
          ),
        ).length,
      };
    });
  const check = async (page: Page, flagsShown: number) => {
    await expect(page.locator('app-design-view .dc img')).toHaveCount(4);
    await expect(page.locator('app-design-view .di:not(.dc) img')).toHaveCount(flagsShown);
    const { cards, looked, answers, text, cut, overlapping } = await seen(page);
    expect(overlapping).toBe(0);
    expect(cut).toBe(0);
    expect(text).toBeGreaterThanOrEqual((40 * page.viewportSize()!.width) / 1920);
    for (const card of cards) {
      expect(card.width).toBeGreaterThanOrEqual((200 * page.viewportSize()!.width) / 1280);
    }
    for (const shown of looked) {
      expect(answers[0].width).toBeGreaterThanOrEqual(shown.width - 1);
    }
    return cards;
  };

  const first: Awaited<ReturnType<typeof check>>[] = [];
  for (const [index, { page }] of hosts.entries()) {
    await expect(async () => {
      first[index] = await check(page, 1);
    }).toPass();
  }
  // The clue comes: no card moves.
  await advance('QUESTION_OPEN', 1);
  for (const [index, { context, page }] of hosts.entries()) {
    await expect(async () => {
      expect(await check(page, 2)).toEqual(first[index]);
    }).toPass();
    await context.close();
  }
});
