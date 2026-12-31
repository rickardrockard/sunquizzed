import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { test } from '../host';
import { subscribe } from '../live-game';

/** The host's list of players during a game, and what it is for: a phone that dies. */

const TRUE_OR_FALSE = 'aa69e2f4-b35f-41c8-ab8b-4b4d17367812';
const PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true };

let quiz: { id: string };

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Players ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = { id };
  for (const added of [version, version + 1]) {
    const question = await request.post(`/api/quizzes/${id}/questions?version=${added}`, {
      data: {
        id: randomUUID(),
        typeId: TRUE_OR_FALSE,
        timeLimitSeconds: 60,
        readingTimeSeconds: 3,
        maxPoints: 1000,
        content: [{ text: 'E2E?' }],
        input: {},
        scoring: { correct: ['true'] },
      },
    });
    expect(question.status()).toBe(201);
  }
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

async function createGame(request: APIRequestContext) {
  const created = await request.post('/api/games', {
    data: { quizId: quiz.id },
  });
  expect(created.status()).toBe(201);
  const { pin, token } = (await created.json()) as {
    pin: string;
    token: string;
  };
  const headers = { 'Game-Token': token };
  return {
    pin,
    token,
    async join(nickname: string) {
      const data = { nickname, joinId: randomUUID() };
      const joined = await request.post(`/api/games/${pin}/players`, { data });
      expect(joined.status()).toBe(201);
      return ((await joined.json()) as { token: string }).token;
    },
    async advance(state: string, questionNumber: number) {
      const data = { state, questionNumber };
      const step = async () =>
        (await request.post(`/api/games/${pin}/advance`, { data, headers })).status();
      // A question takes no step until it has been read, and its options are there.
      if (state === 'QUESTION_OPEN') {
        await expect.poll(step, { timeout: 10_000 }).toBe(204);
      } else {
        expect(await step()).toBe(204);
      }
    },
    async finish() {
      expect((await request.post(`/api/games/${pin}/finish`, { headers })).status()).toBe(204);
    },
  };
}

async function hostsGame(page: Page, game: { pin: string; token: string }) {
  await page.addInitScript(
    ([key, token]) => localStorage.setItem(key, token),
    [`sunquizzed.token.host.${game.pin}`, game.token],
  );
  await page.goto(`/host/${game.pin}`);
}

/** The cross of a player's row, and the question that it asks. */
async function remove(dialog: Locator, name: string, how: 'click' | 'tap' = 'click') {
  await dialog.getByRole('button', { name: `Remove ${name}`, exact: true })[how]();
  await dialog.getByRole('button', { name: `Confirm: remove ${name}` })[how]();
}

/** Where a row is, after whatever is on its way to the page has had time to arrive. */
async function place(row: Locator) {
  const box = (await row.boundingBox())!;
  return [box.x, box.y, box.width, box.height].map(Math.round);
}

for (const [width, height] of [
  [320, 568],
  [568, 320],
  [1280, 720],
  [1920, 1080],
]) {
  test(`no row moves while the game goes on, ${width} by ${height}`, async ({
    browser,
    request,
  }) => {
    test.slow();
    const game = await createGame(request);
    // A long name takes two lines on a narrow screen, with no room to add to it.
    const long = 'Bartholomeus Ågren X';
    for (const name of [long, 'Bo', 'Cy', ...Array.from({ length: 27 }, (_, i) => `P${i + 1}`)]) {
      await game.join(name);
    }
    await game.advance('LOBBY', 0);
    const context = await browser.newContext({ viewport: { width, height } });
    const host = await context.newPage();
    await hostsGame(host, game);
    const open = host.getByRole('button', { name: 'Players' });
    await expect(open).toBeInViewport({ ratio: 1 });
    await open.click();
    const dialog = host.getByRole('dialog');
    await expect(dialog.getByRole('timer')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport({
      ratio: 1,
    });
    const rows = dialog.getByRole('listitem');
    const first = rows.filter({ hasText: long });
    const third = rows.filter({ hasText: 'Cy' });
    await expect(third).toBeAttached();
    const before = [await place(first), await place(third), await place(dialog)];
    const unmoved = async () =>
      expect([await place(first), await place(third), await place(dialog)]).toEqual(before);

    await test.step('players lose their connection, join and are removed', async () => {
      // Those who joined by request never connect, and are shown so after 10 s.
      await expect(first.getByText('Not connected')).toBeVisible({
        timeout: 15_000,
      });
      await unmoved();
      await game.join('Late');
      await expect(dialog.getByRole('heading')).toHaveText('31 players');
      await unmoved();
      await host.waitForTimeout(900);
      await remove(dialog, 'Bo');
      await expect(dialog.getByRole('button', { name: 'Bo is removed' })).toBeVisible();
      await expect(dialog.getByRole('heading')).toHaveText('30 players');
      await unmoved();
    });

    await test.step('the connection is lost and comes back, at the end of the list', async () => {
      const list = dialog.getByRole('region', { name: 'Players' });
      await list.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
      const last = rows.filter({ hasText: 'Late' });
      // Whole, with no message there has been yet.
      await expect(last).toBeInViewport({ ratio: 1 });
      const there = await place(last);
      await context.setOffline(true);
      const lost = dialog.getByText('Connection lost. Trying again…');
      await expect(lost).toBeVisible();
      expect(await place(last)).toEqual(there);
      // Scrolled to its end, the last row is clear of the message where the window has room.
      await list.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
      const [message, row] = [(await lost.boundingBox())!, (await last.boundingBox())!];
      if (height > 500) {
        expect(message.y).toBeGreaterThanOrEqual(row.y + row.height);
      }
      const read = await place(last);
      await context.setOffline(false);
      await expect(lost).toBeHidden({ timeout: 15_000 });
      expect(await place(last)).toEqual(read);
      await list.evaluate((element) => element.scrollTo({ top: 0 }));
      await unmoved();
    });

    await test.step('the question closes, and the game moves on', async () => {
      await game.advance('QUESTION_OPEN', 1);
      await expect(dialog.getByText('The question is closed').first()).toBeVisible();
      await unmoved();
      await game.advance('QUESTION_CLOSED', 1);
      await expect(dialog.getByText('Leaderboard').first()).toBeVisible();
      await unmoved();
      await game.advance('LEADERBOARD', 1);
      // The next question is read, and then its clock starts.
      await expect(dialog.getByText('You can answer soon…').first()).toBeVisible();
      await unmoved();
      await expect(dialog.getByRole('timer')).toBeVisible();
      await unmoved();
    });

    await test.step('only the end of the game closes it', async () => {
      await game.finish();
      await expect(dialog).toBeHidden();
      await expect(host.getByRole('heading', { level: 1 })).toBeFocused();
      await expect(open).toBeHidden();
    });
    await context.close();
  });
}

test('the keyboard opens the list, removes a player and gets back', async ({ page, request }) => {
  const game = await createGame(request);
  await game.join('Anna');
  await game.join('Bo');
  await game.advance('LOBBY', 0);
  await hostsGame(page, game);
  const open = page.getByRole('button', { name: 'Players' });
  await open.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading')).toHaveText('2 players');
  await expect(dialog.getByRole('heading')).toBeFocused();
  const cross = dialog.getByRole('button', { name: 'Remove Bo' });
  // Not Tab: whether it reaches buttons is a setting of the browser.
  await cross.focus();
  await page.waitForTimeout(900);
  await page.keyboard.press('Enter');
  const confirm = dialog.getByRole('button', { name: 'Confirm: remove Bo' });
  await expect(confirm).toBeFocused();
  // Twice in a row is no yes.
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('heading')).toHaveText('2 players');
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await expect(cross).toBeFocused();
  await expect(dialog).toBeVisible();

  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Bo is removed' })).toBeFocused();
  await expect(dialog.getByRole('heading')).toHaveText('1 player');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(open).toBeFocused();
});

for (const [width, height] of [
  [320, 568],
  [568, 320],
  [1280, 720],
]) {
  test(`one press asks, in the row, and moves nothing, ${width} by ${height}`, async ({
    browser,
    request,
  }) => {
    const game = await createGame(request);
    const long = 'Bartholomeus Ågren X';
    for (const name of [long, 'Bo', 'Cy']) {
      await game.join(name);
    }
    await game.advance('LOBBY', 0);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
    const host = await context.newPage();
    await hostsGame(host, game);
    await host.getByRole('button', { name: 'Players' }).tap();
    const dialog = host.getByRole('dialog');
    const rows = dialog.getByRole('listitem');
    await host.waitForTimeout(900);
    for (const name of [long, 'Bo']) {
      const cross = dialog.getByRole('button', { name: `Remove ${name}`, exact: true });
      await cross.scrollIntoViewIfNeeded();
      const before = [await place(rows.first()), await place(rows.filter({ hasText: name }))];
      const pressed = (await cross.boundingBox())!;
      await cross.tap();
      const confirm = dialog.getByRole('button', { name: `Confirm: remove ${name}` });
      await expect(confirm).toBeVisible();
      expect([await place(rows.first()), await place(rows.filter({ hasText: name }))]).toEqual(
        before,
      );
      const box = (await confirm.boundingBox())!;
      // Nowhere under the first press, and large enough to hit.
      expect(box.x + box.width).toBeLessThanOrEqual(pressed.x);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      // All of the name is in it.
      expect(await confirm.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
      // A double press asks, and no more.
      await cross.dblclick();
      await expect(confirm).toBeVisible();
      await dialog.getByRole('heading').tap();
      await expect(confirm).toBeHidden();
    }
    await expect(dialog.getByRole('heading')).toHaveText('3 players');
    await context.close();
  });
}

/** How far down the first row is, at many widths around those where the header wraps. */
async function tops(host: Page): Promise<number[]> {
  const found: number[] = [];
  for (const height of [320, 700]) {
    for (let width = 300; width <= 640; width += 4) {
      await host.setViewportSize({ width, height });
      found.push(
        await host
          .locator('dialog li')
          .first()
          .evaluate((row) => Math.round(row.getBoundingClientRect().top)),
      );
    }
  }
  return found;
}

for (const [from, language] of [
  [10, 'en'],
  [100, 'sv'],
] as const) {
  test(`the list stays put when ${from} players become one fewer (${language})`, async ({
    browser,
    request,
  }) => {
    test.slow();
    const game = await createGame(request);
    for (let number = 1; number <= from; number++) {
      await game.join(`P${number}`);
    }
    await game.advance('LOBBY', 0);
    const context = await browser.newContext({
      locale: language === 'sv' ? 'sv-SE' : 'en-US',
    });
    const host = await context.newPage();
    await hostsGame(host, game);
    const text =
      language === 'sv'
        ? { open: 'Spelare', remove: 'Ta bort P1', yes: 'Bekräfta: ta bort P1', now: 'spelare' }
        : { open: 'Players', remove: 'Remove P1', yes: 'Confirm: remove P1', now: 'players' };
    await host.getByRole('button', { name: text.open }).click();
    const dialog = host.getByRole('dialog');
    const sizes = [100, 125, 150];
    const measure = async () => {
      const found: number[][] = [];
      for (const size of sizes) {
        await host.evaluate((s) => (document.documentElement.style.fontSize = `${s}%`), size);
        found.push(await tops(host));
      }
      await host.evaluate(() => (document.documentElement.style.fontSize = ''));
      return found;
    };
    const before = await measure();
    await host.setViewportSize({ width: 1280, height: 720 });
    await dialog.getByRole('button', { name: text.remove, exact: true }).click();
    await dialog.getByRole('button', { name: text.yes, exact: true }).click();
    await expect(dialog.getByRole('heading')).toHaveText(`${from - 1} ${text.now}`);
    expect(await measure()).toEqual(before);
    await context.close();
  });
}

test('the list stays put when question 9 becomes question 10', async ({ page, request }) => {
  test.slow();
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  for (let added = 0; added < 8; added++) {
    const question = await request.post(
      `/api/quizzes/${quiz.id}/questions?version=${version + added}`,
      {
        data: {
          id: randomUUID(),
          typeId: TRUE_OR_FALSE,
          timeLimitSeconds: 60,
          readingTimeSeconds: 3,
          maxPoints: 1000,
          content: [{ text: 'E2E?' }],
          input: {},
          scoring: { correct: ['true'] },
        },
      },
    );
    expect(question.status()).toBe(201);
  }
  const game = await createGame(request);
  const anna = await game.join('Anna');
  // A player who has never connected keeps the place only for a short while.
  await page.goto('/');
  await subscribe(page, anna);
  await game.advance('LOBBY', 0);
  for (let question = 1; question < 9; question++) {
    await game.advance('QUESTION_OPEN', question);
    await game.advance('QUESTION_CLOSED', question);
    await game.advance('LEADERBOARD', question);
  }
  await hostsGame(page, game);
  await page.getByRole('button', { name: 'Players' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Question 9 of 10').first()).toBeVisible();
  const before = await tops(page);
  await game.advance('QUESTION_OPEN', 9);
  await game.advance('QUESTION_CLOSED', 9);
  await game.advance('LEADERBOARD', 9);
  await expect(dialog.getByText('Question 10 of 10').first()).toBeVisible();
  await expect(dialog.getByRole('timer')).toBeVisible();
  expect(await tops(page)).toEqual(before);
});

test('a second press where the list was opened removes no one', async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const game = await createGame(request);
  for (let number = 1; number <= 12; number++) {
    await game.join(`P${number}`);
  }
  await game.advance('LOBBY', 0);
  await hostsGame(page, game);
  await page.getByRole('button', { name: 'Players' }).click();
  // At once, before the button under the pointer takes a press: it does not even ask.
  await page.getByRole('dialog').getByRole('button', { name: 'Remove P1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirm: remove P1' })).toBeHidden();
  await expect(page.getByRole('dialog', { name: '12 players' })).toBeVisible();
});

test('a phone dies, the host removes the player, who joins on another', async ({
  browser,
  request,
}) => {
  const game = await createGame(request);
  const hostContext = await browser.newContext({ ...PHONE });
  const host = await hostContext.newPage();
  await hostsGame(host, game);

  const join = async (name: string) => {
    const context = await browser.newContext(PHONE);
    const page = await context.newPage();
    await page.goto(`/play/${game.pin}`);
    await page.getByLabel('Nickname').fill(name);
    await page.getByRole('button', { name: 'Join' }).tap();
    return { context, page };
  };
  const anna = await join('Anna');
  const bo = await join('Bo');
  await host.getByRole('button', { name: 'Start the game' }).tap();
  await expect(anna.page.getByRole('heading', { level: 1 })).toHaveText('E2E?');
  await expect(bo.page.getByRole('heading', { level: 1 })).toHaveText('E2E?');
  await bo.context.close();

  const spare = await join('Bo');
  await expect(
    spare.page.getByText('Someone in the game already has that nickname.'),
  ).toBeVisible();
  await host.getByRole('button', { name: 'Players' }).tap();
  const dialog = host.getByRole('dialog');
  await expect(
    dialog.getByRole('listitem').filter({ hasText: 'Bo' }).getByText('Not connected'),
  ).toBeVisible({ timeout: 20_000 });
  await host.waitForTimeout(900);
  await remove(dialog, 'Bo', 'tap');
  await expect(dialog.getByRole('button', { name: 'Bo is removed' })).toBeVisible();

  await spare.page.getByRole('button', { name: 'Join' }).tap();
  await expect(spare.page.getByRole('heading', { level: 1 })).toHaveText('You’re in!');
  await dialog.getByRole('button', { name: 'Close' }).tap();

  // Anna's answer closes the question, since the new player plays from the next one.
  await anna.page.getByRole('button', { name: 'True' }).tap();
  await expect(anna.page.getByRole('heading', { level: 1 })).toHaveText('Correct!');
  await host.getByRole('button', { name: 'Show the leaderboard' }).tap();
  await host.getByRole('button', { name: 'Next question' }).tap();
  await expect(spare.page.getByRole('heading', { level: 1 })).toHaveText('E2E?');
  // Options that have just appeared take no press.
  await expect(spare.page.getByRole('button', { name: 'True' })).toBeVisible();
  await spare.page.waitForTimeout(500);
  await spare.page.getByRole('button', { name: 'True' }).tap();
  await expect(spare.page.getByText('Your answer has arrived.')).toBeVisible();

  for (const context of [hostContext, anna.context, spare.context]) {
    await context.close();
  }
});
