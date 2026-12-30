import { randomUUID } from 'node:crypto';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';
import { test } from '../host';
import { png, remove, upload } from '../media';

// A whole game of questions with a design: three players on different screens, one in Swedish, a
// reload and a lost connection on the way, and nothing secret sent to a phone before its time.

let quiz: { id: string; title: string };
let picture: string;

const text = (id: string, value: string) => ({ id, block: 'text', text: value });
const media = (id: string) => ({ id, block: 'media', file: picture });
const area = (id: string, ...blocks: object[]) => ({ id, blocks });
const ask = (blocks: string[], right: string[], pick = 'one') => ({
  asks: [{ id: 'k1', do: 'click', blocks, pick, right }],
});

/** The five questions, each with what it asks and the names of the buttons to press. */
function questions() {
  const sentence = (value: string) => [area('a1', text('q', value))];
  return [
    {
      rows: [
        sentence('One?'),
        [area('a2', media('p'))],
        [area('a3', text('b1', 'True'), text('b2', 'False'))],
      ],
      ...ask(['b1', 'b2'], ['b1']),
      right: [/True/],
      wrong: [/False/],
    },
    {
      rows: [sentence('Two?'), [area('a2', ...['b1', 'b2', 'b3', 'b4'].map(media))]],
      ...ask(['b1', 'b2', 'b3', 'b4'], ['b2']),
      right: [/^B/],
      wrong: [/^D/],
    },
    {
      rows: [
        sentence('Three?'),
        [
          area(
            'a2',
            text('b1', 'Oslo'),
            text('b2', 'Bergen'),
            text('b3', 'Stockholm'),
            text('b4', 'Malmö'),
          ),
        ],
      ],
      ...ask(['b1', 'b2', 'b3', 'b4'], ['b1', 'b3'], 'many'),
      right: [/Oslo/, /Stockholm/],
      wrong: [/Oslo/],
    },
    {
      rows: [
        sentence('Four?'),
        [
          area('a2', media('p')),
          area('a3', text('b1', 'House'), text('b2', 'Boat'), text('b3', 'Noise')),
        ],
      ],
      ...ask(['b1', 'b2', 'b3'], ['b3']),
      right: [/Noise/],
      wrong: [/Boat/],
    },
    {
      rows: [
        sentence('Five?'),
        [area('a2', text('h', 'A hint')), area('a3', text('b1', 'Seven'), text('b2', 'Eight'))],
      ],
      ...ask(['b1', 'b2'], ['b1']),
      right: [/Seven/],
      wrong: [/Eight/],
    },
  ];
}

test.beforeEach(async ({ request, baseURL }) => {
  picture = (await (await upload(request, baseURL!, png(400, 300))).json()).file;
  const title = `E2E Design game ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = { id, title };
  for (const [index, { rows, asks }] of questions().entries()) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version + index}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 90,
        readingTimeSeconds: 2,
        maxPoints: 1000,
        design: { rows, asks },
      },
    });
    expect(added.status()).toBe(201);
  }
});

test.afterEach(async ({ request, baseURL }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz.id}?version=${version}`)).status()).toBe(204);
  // Refused while the game still holds it: then the file goes with the host.
  await remove(request, baseURL!, picture);
});

interface State {
  state: string;
  questionNumber: number;
  question?: {
    design?: { asks: { blocks: string[] }[]; rows: { blocks: Record<string, unknown>[] }[][] };
  };
  solution?: unknown;
  answer?: unknown;
  answers?: unknown;
  me: { points: number };
}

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

/** Presses until it shows: what has just appeared takes no press for a moment. */
async function press(page: Page, name: RegExp, shows: () => Promise<void>) {
  await expect(async () => {
    await page.locator('app-design-view').getByRole('button', { name }).click({ timeout: 1000 });
    await shows();
  }).toPass({ timeout: 15_000 });
}

/** Picks one of several, without pressing it off again. */
async function pick(page: Page, name: RegExp) {
  const button = page.locator('app-design-view').getByRole('button', { name });
  await expect(async () => {
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true', { timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

test('a game of questions with a design is played to the end', async ({ browser, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.goto(`/quizzes/${quiz.id}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;

  let line: WebSocketRoute | undefined;
  const players = [];
  for (const [nickname, locale, viewport] of [
    ['Anna', 'en-US', { width: 360, height: 640 }],
    ['Bo', 'sv-SE', { width: 390, height: 844 }],
    ['Cy', 'en-US', { width: 1280, height: 720 }],
  ] as const) {
    const context = await browser.newContext({ viewport, locale, hasTouch: viewport.width < 500 });
    const phone = await context.newPage();
    const seen = states(phone);
    if (nickname === 'Cy') {
      // So that the test can cut Cy's connection.
      await phone.routeWebSocket(/\/api\/live$/, (socket) => {
        socket.connectToServer();
        line = socket;
      });
    }
    await phone.goto(`/play/${pin}`);
    const swedish = locale === 'sv-SE';
    await phone.getByLabel(swedish ? 'Smeknamn' : 'Nickname').fill(nickname);
    await phone.getByRole('button', { name: swedish ? 'Gå med' : 'Join', exact: true }).click();
    await expect(
      phone.getByRole('heading', { name: swedish ? 'Du är med!' : 'You’re in!' }),
    ).toBeVisible();
    players.push({
      phone,
      seen,
      send: swedish ? /^Skicka/ : /^Send/,
      arrived: swedish ? 'Svaret har kommit fram.' : 'Your answer has arrived.',
    });
  }
  const [anna, bo, cy] = players;

  await page.getByRole('button', { name: 'Start the game' }).click();
  for (const [index, question] of questions().entries()) {
    await test.step(`question ${index + 1}`, async () => {
      const many = question.asks[0].pick === 'many';
      const answer = async (player: (typeof players)[number], names: RegExp[]) => {
        // The game has the answer. The last one closes the question, so the phone says no more
        // than that.
        const has = () =>
          expect
            .poll(() => player.seen.some((s) => s.questionNumber === index + 1 && s.answer), {
              timeout: 3000,
            })
            .toBe(true);
        // With "pick one", the press itself sends.
        if (!many) return press(player.phone, names[0], has);
        for (const name of names) await pick(player.phone, name);
        await player.phone.getByRole('button', { name: player.send }).click();
        await has();
      };

      if (index === 2) {
        // A reload in the middle of an answer that is not sent yet.
        await pick(anna.phone, question.right[0]);
        await anna.phone.reload();
      }
      if (index === 3) {
        // A connection that is lost while the question is open.
        await expect(cy.phone.getByRole('button', { name: question.right[0] })).toBeVisible();
        const sent = cy.seen.length;
        await line!.close();
        await expect.poll(() => cy.seen.length).toBeGreaterThan(sent);
      }
      await answer(anna, question.right);
      if (index === 4) {
        // A reload after the answer has been sent.
        await anna.phone.reload();
        await expect(anna.phone.getByText(anna.arrived)).toBeVisible();
      }
      await answer(bo, question.wrong);
      await answer(cy, index % 2 ? question.wrong : question.right);

      const last = index === questions().length - 1;
      await page
        .getByRole('button', { name: last ? 'Show the final result' : 'Show the leaderboard' })
        .click();
      if (!last) await page.getByRole('button', { name: 'Next question' }).click();
    });
  }

  for (const { seen } of players) {
    await expect.poll(() => seen.at(-1)?.state).toBe('FINISHED');
    for (const state of seen) {
      if (state.state !== 'QUESTION_READING' && state.state !== 'QUESTION_OPEN') continue;
      expect(state.solution).toBeUndefined();
      expect(state.answers).toBeUndefined();
      expect(JSON.stringify(state)).not.toContain('"right"');
      if (state.state === 'QUESTION_READING') {
        const { asks, rows } = state.question!.design!;
        const blocks = rows.flat().flatMap((each) => each.blocks);
        for (const block of blocks.filter(({ id }) => asks[0].blocks.includes(id as string))) {
          expect(block['hidden']).toBe(true);
          expect(block['text'] ?? block['file']).toBeUndefined();
        }
      }
    }
    expect(seen.filter(({ state }) => state === 'QUESTION_READING').length).toBeGreaterThan(0);
  }
  const [first, second, third] = [anna, cy, bo].map(({ seen }) => seen.at(-1)!.me.points);
  expect(first).toBeGreaterThan(second);
  expect(second).toBeGreaterThan(third);
  expect(third).toBe(0);

  await Promise.all(players.map(({ phone }) => phone.context().close()));
});
