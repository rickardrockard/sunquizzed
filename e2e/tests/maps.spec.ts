import { randomUUID } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';
import { sendButton } from '../answer';

// Questions with maps, on two phones that are pressed with a finger: made in the studio and played,
// with nothing about what is right sent too early, and countries too small to see that are hit.

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Maps ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = { id: (await created.json()).id, title };
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

interface View {
  west: number;
  south: number;
  east: number;
  north: number;
}
interface State {
  state: string;
  questionNumber: number;
  answer?: unknown;
  solution?: unknown;
  answers?: { given?: Record<string, { nickname: string; share: number }[]> };
  question?: { design: Design };
  me?: { points: number };
}
interface Design {
  rows: { blocks: { block: string; view?: View; layers?: string[]; marks?: object[] }[] }[][];
}

const mapOf = ({ rows }: Design) =>
  rows
    .flat()
    .flatMap((area) => area.blocks)
    .find((block) => block.block === 'map')!;

/** All states that the page has been sent. */
function states(page: Page) {
  const seen: State[] = [];
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      const [head, body] = String(payload).split('\n\n');
      if (head.startsWith('MESSAGE')) seen.push(JSON.parse(body.replace(/\0$/, '')));
    }),
  );
  return seen;
}

async function join(browser: Browser, pin: string, nickname: string, width = 360, height = 640) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
    // The map then comes closer at once, not by a flight that a press would have to wait for.
    reducedMotion: 'reduce',
  });
  const phone = await context.newPage();
  const seen = states(phone);
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, nickname);
  return { phone, seen };
}

/** Starts a game of the quiz from its page. */
async function start(page: Page) {
  await page.goto(`/quizzes/${quiz.id}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  return new URL(page.url()).pathname.split('/').pop()!;
}

const mercator = (lat: number) =>
  (-Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;

/**
 * Puts a finger on a place of the earth, again and again while the map comes closer, as the app
 * does: four times, while it is far out or an outline is within a finger of the press, up to 5 km
 * across. `border` is how far the place is from the nearest outline, in degrees; without it, the
 * pressing stops when the map is close.
 *
 * It first waits for `asked`: until the next question has reached the phone, what it shows is the
 * closed one before it, with a map and buttons of its own that are about to go.
 */
async function put(
  phone: Page,
  asked: string,
  view: View,
  [lon, lat]: [number, number],
  border = Infinity,
) {
  await expect(phone.getByText(asked, { exact: true })).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Closer' })).toBeVisible();
  const canvas = phone.locator('app-design-view app-map canvas');
  const [top, bottom] = [mercator(view.north), mercator(view.south)];
  let camera: { x: number; y: number; s: number } | undefined;
  for (;;) {
    const box = (await canvas.boundingBox())!;
    const fit = Math.min(box.width / (view.east - view.west), box.height / (bottom - top));
    camera ??= { x: (view.west + view.east) / 2, y: (top + bottom) / 2, s: fit };
    const x = box.x + box.width / 2 + (lon - camera.x) * camera.s;
    const y = box.y + box.height / 2 + (mercator(lat) - camera.y) * camera.s;
    await phone.touchscreen.tap(x, y);

    const most = (box.width * 111.32 * Math.cos((lat * Math.PI) / 180)) / 5;
    let s = camera.s;
    if (s < 44) s = Math.min(48, s * 4);
    else if (border <= 24 / s) s = Math.min(most, s * 4);
    if (s === camera.s) return;
    const closer = camera.s >= 44;
    // The map does not leave its view.
    const within = (value: number, from: number, to: number, size: number) =>
      to - from <= size / s
        ? (from + to) / 2
        : Math.max(from + size / s / 2, Math.min(to - size / s / 2, value));
    camera = {
      x: within(lon, view.west, view.east, box.width),
      y: within(mercator(lat), top, bottom, box.height),
      s,
    };
    if (border === Infinity && closer) return;
  }
}

/** Sends the pin. What has just appeared takes no press for a moment, so presses until the game
 * has it: the last player's press closes the question, and the phone then says no more than that. */
async function send({ phone, seen }: { phone: Page; seen: State[] }) {
  const button = phone.getByRole('button', { name: /^Send/ });
  const before = seen.filter((state) => state.answer).length;
  await expect(async () => {
    if (await button.isVisible()) await button.tap({ timeout: 1000 });
    await expect
      .poll(() => seen.filter((state) => state.answer).length, { timeout: 1000 })
      .toBeGreaterThan(before);
  }).toPass({ timeout: 15_000 });
}

/** Nothing in what a phone got before the question closed says what is right. */
function secret(seen: State[]) {
  const before = seen.filter(({ state }) => /READING|OPEN/.test(state));
  expect(before.length).toBeGreaterThan(0);
  for (const state of before) {
    expect(state.solution).toBeUndefined();
    expect(state.answers).toBeUndefined();
    expect(JSON.stringify(state)).not.toContain('"right"');
    const map = mapOf(state.question!.design);
    // A marked country's name is left out by the page: the others may be named.
    if (!map.marks) {
      for (const layer of ['names', 'townNames']) expect(map.layers ?? []).not.toContain(layer);
    }
    for (const mark of map.marks ?? []) expect(Object.keys(mark)).toEqual(['area']);
  }
}

test('maps made in the studio are played by two phones', async ({ browser, page }) => {
  test.setTimeout(120_000);
  const sentence = page.getByRole('textbox', { name: 'Write your question or a text' });
  const save = async () => {
    await page.getByRole('button', { name: 'Save question' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
  };
  /** Chooses the first thing found by the name. */
  const find = async (label: RegExp, name: string, hit: RegExp) => {
    await page.getByRole('textbox', { name: label }).fill(name);
    await page.getByRole('button', { name: hit }).click();
  };
  const host = states(page);

  await test.step('without a time bonus, three questions are made', async () => {
    await page.goto(`/quizzes/${quiz.id}`);
    await page.getByRole('button', { name: 'Change time to answer' }).click();
    await page.getByRole('radio', { name: 'Time limit, speed gives no extra points' }).check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    for (const [question, answer, hit, layer] of [
      ['Where is Burkina Faso?', 'Burkina', /^Burkina Faso Country/, 'Names of countries'],
      ['Where is Sofia?', 'Sofia', /^Sofia Town in Bulgaria/, 'Names of towns'],
    ] as const) {
      await page.getByRole('button', { name: 'Add question' }).click();
      await page.getByRole('button', { name: /^Pin on the map A question/ }).click();
      await sentence.fill(question);
      await find(/Search the map/, answer, hit);
      await page.getByRole('button', { name: layer }).click();
      await save();
    }

    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByRole('button', { name: /^Pick the right answer/ }).click();
    await sentence.fill('Which country is marked?');
    await page.getByRole('button', { name: 'New area below' }).click();
    const added = page.locator('section.area').last();
    await added.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Map/ }).click();
    await find(/Search the map/, 'Norway', /^Norway Country/);
    await page.getByRole('button', { name: 'Names of countries' }).click();
    const answers = page.locator('section.area.click textarea');
    for (const [index, name] of ['Norway', 'Sweden', 'Finland', 'Iceland'].entries()) {
      await answers.nth(index).fill(name);
    }
    await page.getByRole('button', { name: 'Right: answer A' }).click();
    await save();
    await expect(page.locator('app-question-summary')).toHaveCount(3);
  });

  const { questions } = await (await page.request.get(`/api/quizzes/${quiz.id}`)).json();
  const [burkina, sofia] = questions.map(({ design }: { design: Design }) => mapOf(design).view);
  expect(questions.map(({ maxPoints }: { maxPoints: number }) => maxPoints)).toEqual([1, 1, 1]);

  const pin = await start(page);
  const anna = await join(browser, pin, 'Anna', 390, 844);
  const bo = await join(browser, pin, 'Bo');
  const players = [anna, bo];
  await page.getByRole('button', { name: 'Start the game' }).click();
  const next = async () => {
    await page.getByRole('button', { name: 'Show the leaderboard' }).click();
    await page.getByRole('button', { name: 'Next question' }).click();
  };
  const points = async (number: number, expected: number[]) => {
    for (const [index, { seen }] of players.entries()) {
      await expect
        .poll(() => seen.findLast((s) => s.state === 'QUESTION_CLOSED')?.questionNumber)
        .toBe(number);
      expect(seen.at(-1)!.me!.points).toBe(expected[index]);
    }
  };

  await test.step('Burkina Faso, with a reload before the pin is sent', async () => {
    await put(anna.phone, 'Where is Burkina Faso?', burkina, [-1.4, 12.5]);
    await anna.phone.reload();
    await put(anna.phone, 'Where is Burkina Faso?', burkina, [-1.4, 12.5]);
    await send(anna);
    await put(bo.phone, 'Where is Burkina Faso?', burkina, [-52, -10]);
    await send(bo);
    await expect(page.getByText('1 of 2 were right')).toBeVisible();
    for (const { phone } of players) {
      await expect(phone.getByText('Right answer: Burkina Faso')).toBeVisible();
    }
    await points(1, [1, 0]);
  });
  await next();

  await test.step('Sofia', async () => {
    await put(anna.phone, 'Where is Sofia?', sofia, [23.32, 42.7]);
    await send(anna);
    await put(bo.phone, 'Where is Sofia?', sofia, [-3.7, 40.4]);
    await send(bo);
    await expect(page.getByText('1 of 2 were right')).toBeVisible();
    for (const { phone } of players) {
      await expect(phone.getByText('Right answer: Sofia')).toBeVisible();
      await expect(phone.getByText(/Your pin is [\d,]+ km away/)).toBeVisible();
    }
    await points(2, [2, 0]);
    // A reload once it is closed shows the same.
    await bo.phone.reload();
    await expect(bo.phone.getByText(/Your pin is [\d,]+ km away/)).toBeVisible();
  });
  await next();

  await test.step('a marked country, with names to press', async () => {
    for (const [player, name] of [
      [anna, /Norway/],
      [bo, /Sweden/],
    ] as const) {
      const button = player.phone.locator('app-design-view').getByRole('button', { name });
      // What has just appeared takes no press for a moment.
      await expect(async () => {
        if (await button.isEnabled()) await button.tap({ timeout: 1000 });
        const confirm = sendButton(player.phone);
        if (await confirm.isVisible()) await confirm.tap({ timeout: 1000 });
        await expect
          .poll(() => player.seen.some((s) => s.questionNumber === 3 && s.answer), { timeout: 1000 })
          .toBe(true);
      }).toPass({ timeout: 15_000 });
    }
    await points(3, [3, 0]);
  });

  for (const { seen } of players) secret(seen);
  // The town that is asked for has its name in the question's text and nowhere else.
  for (const state of bo.seen.filter((s) => s.questionNumber === 2 && s.state === 'QUESTION_OPEN')) {
    expect(JSON.stringify(state)).not.toContain('"name":"Sofia"');
  }
  expect(host.filter((s) => /READING|OPEN/.test(s.state) && s.solution)).toEqual([]);
  await Promise.all(players.map(({ phone }) => phone.context().close()));
});

test('countries too small to see are hit by finger, and just outside is not', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const europe = { west: -25, south: 34, east: 45, north: 71 };
  const pacific = { west: 150, south: -20, east: 180, north: 18 };
  // Where each finger goes, inside and outside, with how far that is from the border.
  const countries: {
    id: string;
    view: View;
    inside: [[number, number], number];
    outside: [[number, number], number];
  }[] = [
    {
      id: 'LU',
      view: europe,
      inside: [[6.13, 49.75], 0.2],
      outside: [[5.705, 49.55], 0.02],
    },
    {
      id: 'VA',
      view: europe,
      inside: [[12.4525, 41.9035], 0.003],
      outside: [[12.4603, 41.9035], 0.0024],
    },
    {
      id: 'NR',
      view: pacific,
      inside: [[166.932, -0.522], 0.02],
      outside: [[166.975, -0.52], 0.018],
    },
  ];
  let { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  for (const { id, view } of countries) {
    const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=${version++}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 90,
        readingTimeSeconds: 0,
        maxPoints: 1,
        design: {
          rows: [
            [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: `Where is ${id}?` }] }],
            [{ id: 'a2', blocks: [{ id: 'm', block: 'map', view, layers: ['borders'] }] }],
          ],
          asks: [{ id: 'k1', do: 'pin', blocks: ['m'], right: { area: id } }],
        },
      },
    });
    expect(added.status()).toBe(201);
  }

  const host = states(page);
  const pin = await start(page);
  const anna = await join(browser, pin, 'Anna');
  const bo = await join(browser, pin, 'Bo');
  await page.getByRole('button', { name: 'Start the game' }).click();
  for (const [index, { id, view, inside, outside }] of countries.entries()) {
    await test.step(id, async () => {
      await put(anna.phone, `Where is ${id}?`, view, ...inside);
      await send(anna);
      await put(bo.phone, `Where is ${id}?`, view, ...outside);
      await send(bo);
      await expect
        .poll(() => host.at(-1)?.answers?.given?.k1?.map((g) => [g.nickname, g.share]))
        .toEqual([
          ['Anna', 1],
          ['Bo', 0],
        ]);
      if (index < countries.length - 1) {
        await page.getByRole('button', { name: 'Show the leaderboard' }).click();
        await page.getByRole('button', { name: 'Next question' }).click();
      }
    });
  }
  await Promise.all([anna, bo].map(({ phone }) => phone.context().close()));
});
