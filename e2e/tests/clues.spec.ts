import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';

// A question with clues, for fewer and fewer points: one brought by the host, one by the time, on
// two phones, with a reload in between, and nothing of a clue sent before it comes. Then changed.

const CLUES = ['More sheep than people live there.', 'Its capital is Wellington.'];
let quiz: string;

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Clues ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = id;
  const text = (block: string, value: string, step?: number) => ({
    id: block,
    block: 'text',
    text: value,
    step,
  });
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 10,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: {
        rows: [
          [
            {
              id: 'a1',
              blocks: [
                text('q', 'Which country?'),
                text('c2', CLUES[0], 2),
                text('c3', CLUES[1], 3),
              ],
            },
          ],
          [{ id: 'a2', blocks: [{ id: 'f', block: 'field' }] }],
        ],
        asks: [
          {
            id: 'k1',
            do: 'type',
            blocks: ['f'],
            right: { texts: ['New Zealand'] },
          },
        ],
        stepPoints: [600, 300],
      },
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

interface State {
  state: string;
  question?: { step?: number };
  solution?: unknown;
}

test('clues come one after another, for fewer points', async ({ browser, page }) => {
  test.setTimeout(90_000);
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;

  const join = async (nickname: string, width: number, height: number) => {
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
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
    await expect(phone.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
    return { phone, seen };
  };
  const anna = await join('Anna', 390, 844);
  const bo = await join('Bo', 360, 640);
  await page.getByRole('button', { name: 'Start the game' }).click();
  const send = async (phone: Page, answer: string) => {
    await phone.locator('app-design-view input').fill(answer);
    await expect(async () => {
      await phone.getByRole('button', { name: 'Send answer' }).tap({ timeout: 1000 });
      await expect(phone.getByRole('button', { name: 'Send answer' })).toBeHidden();
    }).toPass({ timeout: 8000 });
  };

  await expect(anna.phone.getByText('Clue 1 of 3, 1,000 points')).toBeVisible();
  await send(bo.phone, 'new zealand');
  await page.getByRole('button', { name: 'Next clue' }).click();
  await expect(anna.phone.getByText(CLUES[0])).toBeVisible();
  await anna.phone.reload();
  await expect(anna.phone.getByText('Clue 2 of 3, 600 points')).toBeVisible();
  await expect(anna.phone.getByText(CLUES[0])).toBeVisible();
  await expect(anna.phone.getByText(CLUES[1])).toBeHidden();

  // The last one comes when the time of the one before is over.
  await expect(anna.phone.getByText(CLUES[1])).toBeVisible({ timeout: 20_000 });
  await send(anna.phone, 'New Zealand');
  await expect.poll(() => anna.seen.at(-1)?.state).toBe('QUESTION_CLOSED');
  await expect(anna.phone.getByText('+300')).toBeVisible();
  await expect(bo.phone.getByText('+1,000')).toBeVisible();

  for (const { seen } of [anna, bo]) {
    const open = seen.filter(({ state }) => state === 'QUESTION_OPEN');
    expect(open.length).toBeGreaterThan(0);
    for (const state of open) {
      expect(state.solution).toBeUndefined();
      const sent = JSON.stringify(state);
      CLUES.forEach((clue, index) => {
        if (state.question!.step! < index + 2) expect(sent).not.toContain(clue);
      });
    }
  }
  await Promise.all([anna, bo].map(({ phone }) => phone.context().close()));

  // Opened again in the studio and changed, its clues and their points are still there.
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Edit question 1' }).click();
  await page.locator('textarea').first().fill('Which country is it?');
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const { questions } = await (await page.request.get(`/api/quizzes/${quiz}`)).json();
  const { rows, stepPoints } = questions[0].design;
  expect(stepPoints).toEqual([600, 300]);
  expect(rows[0][0].blocks.map((block: { step?: number }) => block.step ?? 1)).toEqual([1, 2, 3]);
});

test('a new clue may take the place of the one before, and nothing moves', async ({
  browser,
  page,
}) => {
  // The host chooses it in the studio.
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Edit question 1' }).click();
  await page.getByRole('button', { name: 'Replace the one before' }).click();
  // The only thing there from the start is suggested to be the first clue: the host says otherwise.
  const when = page.getByRole('combobox', { name: 'Comes' });
  await expect(when.first()).toHaveValue('1');
  await when.first().selectOption({ label: 'all the time' });
  await expect(when.nth(1)).toHaveValue('2');
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    isMobile: true,
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(phone.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
  await page.getByRole('button', { name: 'Start the game' }).click();

  const screens = [page, phone];
  const sees = async (clue: number) => {
    for (const screen of screens) {
      await expect(screen.getByText('Which country?')).toBeVisible();
      for (const [index, text] of CLUES.entries()) {
        await expect(screen.getByText(text)).toBeVisible({
          visible: index === clue,
        });
      }
    }
  };
  const field = phone.locator('app-design-view input');
  await expect(phone.getByText('Clue 1 of 3, 1,000 points')).toBeVisible();
  await sees(-1);
  const at = await field.boundingBox();
  await page.getByRole('button', { name: 'Next clue' }).click();
  await expect(phone.getByText(CLUES[0])).toBeVisible();
  await sees(0);
  expect(await field.boundingBox()).toEqual(at);
  await page.getByRole('button', { name: 'Next clue' }).click();
  await expect(phone.getByText(CLUES[1])).toBeVisible();
  await sees(1);
  expect(await field.boundingBox()).toEqual(at);

  // Closed, the last clue stays, with the right answer.
  await field.fill('New Zealand');
  await expect(async () => {
    await phone.getByRole('button', { name: 'Send answer' }).tap({ timeout: 1000 });
    await expect(phone.getByRole('button', { name: 'Send answer' })).toBeHidden();
  }).toPass({ timeout: 8000 });
  await expect(phone.getByText('+300')).toBeVisible();
  await sees(1);
  await context.close();
});
