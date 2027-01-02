import { randomUUID } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';

// Naming on the map and typing, on two phones pressed with a finger: a ready-made quiz as it is, a
// changed copy of it, and typed answers. Nothing here depends on how many countries the quiz has.

const READY = 'Countries of Europe';
let made: string[] = [];

test.afterEach(async ({ request }) => {
  for (const id of made.splice(0)) {
    const { version } = await (await request.get(`/api/quizzes/${id}`)).json();
    expect((await request.delete(`/api/quizzes/${id}?version=${version}`)).status()).toBe(204);
  }
});

interface State {
  state: string;
  answer?: unknown;
  solution?: unknown;
  answers?: unknown;
  me?: { points: number };
  question?: { design: { rows: { blocks: { block: string; marks?: object[] }[] }[][] } };
}

async function join(browser: Browser, pin: string, nickname: string, width = 360, height = 640) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  });
  const phone = await context.newPage();
  const seen: State[] = [];
  phone.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      const [head, body] = String(payload).split('\n\n');
      if (head.startsWith('MESSAGE')) seen.push(JSON.parse(body.replace(/\0$/, '')));
    }),
  );
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill(nickname);
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, nickname);
  return { phone, seen };
}

async function pinOf(host: Page) {
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  return new URL(host.url()).pathname.split('/').pop()!;
}

/**
 * Names the next mark. "Next" takes the nearest one without a name, from the middle of the view or
 * the last one named: on the map of Europe first Germany, then Luxembourg, then Belgium.
 */
async function name(phone: Page, country: string) {
  await phone.getByRole('button', { name: 'Next', exact: true }).tap();
  const field = phone.locator('app-suggest-field input');
  await field.fill(country);
  await phone.locator('.d-suggestion').getByText(country, { exact: true }).tap();
  await expect(field).toBeHidden();
}

/** Sends what is filled in. What has just appeared takes no press for a moment. */
async function send({ phone, seen }: { phone: Page; seen: State[] }) {
  const button = phone.getByRole('button', { name: /^Send / });
  await expect(async () => {
    if (await button.isVisible()) await button.tap({ timeout: 1000 });
    await expect.poll(() => seen.some((s) => s.answer), { timeout: 1000 }).toBe(true);
  }).toPass({ timeout: 15_000 });
}

/** Before the question closed, a mark was only its area: no name, and nothing of what is right. */
function secret(seen: State[]) {
  // While it is read, the map is not sent at all.
  const before = seen.filter(({ state }) => /OPEN/.test(state));
  expect(before.length).toBeGreaterThan(0);
  for (const state of before) {
    expect(state.solution).toBeUndefined();
    expect(state.answers).toBeUndefined();
    const map = state.question!.design.rows.flat().flatMap((area) => area.blocks)[1];
    for (const mark of map.marks!) expect(Object.keys(mark)).toEqual(['area']);
  }
}

const tally = (phone: Page, right: number, wrong: number) =>
  expect(phone.getByText(new RegExp(`${right} right, ${wrong} wrong, \\d+ missed`))).toBeVisible();

const points = (player: { seen: State[] }, expected: number) =>
  expect.poll(() => player.seen.at(-1)?.me?.points).toBe(expected);

test('a ready-made quiz is played as it is, with a reload', async ({ browser, page }) => {
  await page.goto('/quizzes');
  await page
    .getByRole('region', { name: 'Ready-made quizzes' })
    .getByRole('button', { name: `Start game: “${READY}”` })
    .click();
  const pin = await pinOf(page);
  const anna = await join(browser, pin, 'Anna', 390, 844);
  const bo = await join(browser, pin, 'Bo');
  await page.getByRole('button', { name: 'Start the game' }).click();

  await name(anna.phone, 'Germany');
  await name(anna.phone, 'Luxembourg');
  await name(anna.phone, 'Spain');
  await anna.phone.reload();
  await expect(anna.phone.getByRole('button', { name: /^Send answer \(3 of/ })).toBeVisible();
  await name(bo.phone, 'Germany');
  await expect(async () => {
    // With names still missing, the first press asks.
    await anna.phone.getByRole('button', { name: /^Send answer \(3 of/ }).tap({ timeout: 1000 });
    await anna.phone.getByRole('button', { name: /^Send with \d+ missing/ }).tap({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await send(anna);

  // Bo sends nothing: what is filled in counts when the question ends.
  await expect.poll(() => bo.seen.some((s) => s.state === 'QUESTION_OPEN')).toBe(true);
  await page.getByRole('button', { name: 'End question now' }).click();
  await tally(anna.phone, 2, 1);
  await tally(bo.phone, 1, 0);
  await points(anna, 2);
  await points(bo, 1);
  for (const { seen } of [anna, bo]) secret(seen);
  await page.getByRole('button', { name: 'Show the final result' }).click();
  for (const [nickname, score] of [
    ['Anna', 2],
    ['Bo', 1],
  ] as const) {
    await expect(page.getByRole('listitem').filter({ hasText: nickname })).toContainText(
      String(score),
    );
  }
  await Promise.all([anna, bo].map(({ phone }) => phone.context().close()));
});

test('a copy without a country and with a minus is played to the end of the time', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const copied = await request.post('/api/quizzes', {
    data: { readyId: 'europe-countries', language: 'en' },
  });
  expect(copied.status()).toBe(201);
  const { id } = await copied.json();
  made.push(id);

  await page.goto(`/quizzes/${id}`);
  await page
    .getByRole('link', { name: /^Edit/ })
    .or(page.getByRole('button', { name: /^Edit/ }))
    .click();
  await page.getByRole('button', { name: 'Unmark Iceland' }).click();
  await page.getByText('Time and points').click();
  await page.getByLabel('Time limit in seconds').fill('20');
  await page.getByLabel('Delay in seconds').fill('0');
  await page.getByLabel('Points for each right').fill('10');
  await page.getByLabel('Minus for each wrong').fill('4');
  await page.getByRole('button', { name: 'Save question' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();

  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  const pin = await pinOf(page);
  const anna = await join(browser, pin, 'Anna', 390, 844);
  const bo = await join(browser, pin, 'Bo');
  await page.getByRole('button', { name: 'Start the game' }).click();

  await name(bo.phone, 'Germany');
  await name(anna.phone, 'Germany');
  await name(anna.phone, 'Spain');
  await expect(async () => {
    await anna.phone.getByRole('button', { name: /^Send answer \(2 of/ }).tap({ timeout: 1000 });
    await anna.phone.getByRole('button', { name: /^Send with \d+ missing/ }).tap({ timeout: 2000 });
  }).toPass({ timeout: 10_000 });
  await send(anna);

  // Bo lets the time run out.
  await expect(bo.phone.getByText(/1 right, 0 wrong, \d+ missed/)).toBeVisible({ timeout: 30_000 });
  await tally(anna.phone, 1, 1);
  await points(anna, 6);
  await points(bo, 10);
  expect(JSON.stringify(anna.seen.at(-1)!.question)).not.toContain('"IS"');
  for (const { seen } of [anna, bo]) secret(seen);
  await Promise.all([anna, bo].map(({ phone }) => phone.context().close()));
});

test('a number, a text that the host rules on, and a country from a list', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Typed ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  made.push(id);
  const patched = await request.patch(`/api/quizzes/${id}?version=${version}`, {
    data: { timing: 'limit' },
  });
  let next = (await patched.json()).version;
  for (const [text, field, right] of [
    [
      'How long is the river, in metres?',
      { number: true, unit: 'metres' },
      { value: 460000, full: 10000, none: 10000 },
    ],
    ['What is the capital of Norway?', {}, { texts: ['Oslo'] }],
    ['In which country is Oslo?', { list: 'countries' }, { items: ['NO'] }],
  ] as const) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${next++}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 90,
        readingTimeSeconds: 0,
        maxPoints: 1,
        design: {
          rows: [
            [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text }] }],
            [{ id: 'a2', blocks: [{ id: 'f', block: 'field', ...field }] }],
          ],
          asks: [{ id: 'k1', do: 'type', blocks: ['f'], right }],
        },
      },
    });
    expect(added.status()).toBe(201);
  }

  await page.goto(`/quizzes/${id}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  const pin = await pinOf(page);
  const anna = await join(browser, pin, 'Anna', 390, 844);
  const bo = await join(browser, pin, 'Bo');
  await page.getByRole('button', { name: 'Start the game' }).click();
  const answer = async (phone: Page, typed: string, fromList = false) => {
    await phone.locator('app-design-view input').fill(typed);
    if (fromList) await phone.locator('.d-suggestion').getByText(typed, { exact: true }).tap();
    await expect(async () => {
      await phone.getByRole('button', { name: 'Send answer' }).tap({ timeout: 1000 });
      await expect(phone.getByRole('button', { name: 'Send answer' })).toBeHidden();
    }).toPass({ timeout: 15_000 });
  };
  const onward = async () => {
    await page.getByRole('button', { name: 'Show the leaderboard' }).click();
    await page.getByRole('button', { name: 'Next question' }).click();
  };

  // Written as in English, with a comma between the thousands.
  await answer(anna.phone, '460,000');
  await answer(bo.phone, '500 000');
  await expect(anna.phone.getByRole('heading', { name: 'Correct!' })).toBeVisible();
  await expect(bo.phone.getByRole('heading', { name: 'Wrong answer' })).toBeVisible();
  await onward();

  await answer(anna.phone, ' oslo ');
  await answer(bo.phone, 'Olso');
  // The list opens by itself, and takes no press at first. The one that waits is last.
  await expect(page.locator('app-judging-list')).toBeVisible();
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Right', exact: true }).last().click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(bo.phone.getByRole('heading', { name: 'Correct!' })).toBeVisible();
  await onward();

  await answer(anna.phone, 'Norway', true);
  await answer(bo.phone, 'Sweden', true);
  await expect(bo.phone.getByText('Right answer: Norway')).toBeVisible();
  await points(anna, 3);
  await points(bo, 1);
  await Promise.all([anna, bo].map(({ phone }) => phone.context().close()));
});
