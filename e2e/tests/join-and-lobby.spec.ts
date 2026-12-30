import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';

const TRUE_OR_FALSE = 'aa69e2f4-b35f-41c8-ab8b-4b4d17367812';
const PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true };

/** A quiz of this run's own. Its games end on their own. */
let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Lobby ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = { id, title };
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      typeId: TRUE_OR_FALSE,
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      content: [{ text: 'E2E?' }],
      input: {},
      scoring: { correct: ['true'] },
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

async function join(page: Page, nickname: string): Promise<void> {
  await page.getByLabel('Nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re in!');
}

test('a host opens a game, players join, and both find their way back', async ({
  browser,
  page: host,
}) => {
  await host.goto('/quizzes');
  await host.getByRole('button', { name: `Start game: “${quiz.title}”` }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  const shownPin = `${pin.slice(0, 3)} ${pin.slice(3)}`;
  await expect(host.getByText(shownPin, { exact: true })).toBeVisible();
  await expect(host.getByRole('img', { name: /QR code/ })).toBeVisible();
  const start = host.getByRole('button', { name: 'Start the game' });
  await expect(start).toHaveAttribute('aria-disabled', 'true');
  await expect(host.getByText('At least one player is needed.')).toBeVisible();

  // One player types the PIN as it is shown, the other follows the address in the QR code.
  const annaContext = await browser.newContext(PHONE);
  const anna = await annaContext.newPage();
  await anna.goto('/');
  await anna.getByLabel('PIN').fill(shownPin);
  await anna.getByRole('button', { name: 'Join' }).click();
  await join(anna, 'Anna');

  const boContext = await browser.newContext(PHONE);
  const bo = await boContext.newPage();
  await bo.goto(`/play/${pin}`);
  await bo.getByLabel('Nickname').fill('anna');
  await bo.getByRole('button', { name: 'Join' }).click();
  await expect(bo.getByText('Someone in the game already has that nickname.')).toBeVisible();
  await expect(bo.getByLabel('Nickname')).toBeFocused();
  await join(bo, 'Bo');

  await expect(host.getByRole('heading', { name: '2 players have joined' })).toBeVisible();
  await expect(anna.getByText('2 players in the game')).toBeVisible();

  await test.step('a reload is the same participant, and so is a second tab', async () => {
    await host.reload();
    await anna.reload();
    await expect(anna.getByRole('heading', { level: 1 })).toHaveText('You’re in!');
    const secondTab = await annaContext.newPage();
    await secondTab.goto(`/play/${pin}`);
    await expect(secondTab.getByText('Anna', { exact: true })).toBeVisible();
    await secondTab.close();
    await expect(host.getByRole('heading', { name: '2 players have joined' })).toBeVisible();
  });

  await test.step('a lost connection is said, and made again', async () => {
    await annaContext.setOffline(true);
    await expect(anna.getByText('Connection lost. Trying again…')).toBeVisible();
    await annaContext.setOffline(false);
    await expect(anna.getByText('Connection lost. Trying again…')).toBeHidden();
    await expect(anna.getByRole('heading', { level: 1 })).toHaveText('You’re in!');
  });

  await test.step('the host removes a player, who can join again', async () => {
    await host.getByRole('button', { name: 'Remove Bo' }).click();
    await expect(bo.getByRole('heading', { level: 1 })).toHaveText(
      'The host removed you from the game',
    );
    await expect(host.getByRole('heading', { name: '1 player has joined' })).toBeVisible();
    await bo.getByRole('button', { name: 'Join again' }).click();
    await join(bo, 'Bosse');
  });

  await test.step('the host is told how to help a phone', async () => {
    await host.getByRole('button', { name: 'Phone won’t connect?' }).click();
    const help = host.getByRole('dialog', { name: 'Phone won’t connect?' });
    await expect(help).toContainText(new URL(host.url()).origin);
    await host.keyboard.press('Escape');
    await expect(help).toBeHidden();
    await expect(host.getByRole('button', { name: 'Phone won’t connect?' })).toBeFocused();
  });

  await test.step('starting moves everyone on', async () => {
    await start.click();
    for (const page of [host, anna, bo]) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('E2E?');
    }
  });

  await test.step('ending it is asked about first', async () => {
    await host.getByRole('button', { name: 'End the game' }).click();
    await host.getByRole('button', { name: 'Yes, end the game' }).click();
    for (const page of [host, anna, bo]) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('The game is over');
    }
    // Ended with the question open, so no one has a point.
    await expect(host.getByText('No one scored any points.')).toBeVisible();
  });

  await annaContext.close();
  await boContext.close();
});

test('a PIN that is too short is told at the PIN', async ({ page }) => {
  await page.goto('/play');
  await page.getByLabel('PIN').fill('12 34');
  await page.getByLabel('Nickname').fill('Anna');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('A PIN is six digits.')).toBeVisible();
  await expect(page.getByLabel('PIN')).toBeFocused();
});

test('the host sees the whole QR code, also in a low window and with large text', async ({
  browser,
  asHost,
  request,
}) => {
  // A long title once pushed the code below the fold.
  const title = `E2E En mycket lång titel om Sveriges landskap, älvar och sjöar ${randomUUID()}`;
  const renamed = await request.patch(`/api/quizzes/${quiz.id}?version=2`, { data: { title } });
  expect(renamed.status()).toBe(200);
  quiz.title = title;

  for (const { width, height, text } of [
    { width: 1280, height: 720, text: 100 },
    { width: 1366, height: 650, text: 100 },
    { width: 1280, height: 600, text: 100 },
    { width: 960, height: 540, text: 100 },
    { width: 1280, height: 720, text: 200 },
    { width: 960, height: 540, text: 200 },
  ]) {
    await test.step(`${width} by ${height}, text ${text} %`, async () => {
      const context = await browser.newContext({ viewport: { width, height } });
      await asHost(context);
      const host = await context.newPage();
      await host.goto('/quizzes');
      await host.addStyleTag({ content: `html { font-size: ${text}% }` });
      await host.getByRole('button', { name: `Start game: “${title}”` }).click();
      const code = host.getByRole('img', { name: /QR code/ });
      await expect(code).toBeInViewport({ ratio: 1 });

      await context.setOffline(true);
      await expect(host.getByText('Connection lost. Trying again…')).toBeVisible();
      await expect(code).toBeInViewport({ ratio: 1 });
      await context.close();
    });
  }
});

test('the keys scroll a long player list, and a second press removes no one else', async ({
  page: host,
  request,
}) => {
  await host.setViewportSize({ width: 1280, height: 720 });
  await host.goto('/quizzes');
  await host.getByRole('button', { name: `Start game: “${quiz.title}”` }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  for (let number = 1; number <= 25; number++) {
    const data = { nickname: `Player ${number}`, joinId: randomUUID() };
    expect((await request.post(`/api/games/${pin}/players`, { data })).status()).toBe(201);
  }
  await expect(host.getByRole('heading', { name: '25 players have joined' })).toBeVisible();
  const newest = host.getByRole('listitem').filter({ hasText: 'Player 25' });
  const oldest = host.getByRole('listitem').filter({ hasText: /Player 1(?!\d)/ });
  // In the order they joined, and the list follows to whoever just did.
  await expect(newest).toBeInViewport();
  await expect(oldest).not.toBeInViewport();
  await host.keyboard.press('Home');
  await expect(oldest).toBeInViewport();
  await host.keyboard.press('End');
  await expect(newest).toBeInViewport();

  const cross = host.getByRole('button', { name: 'Remove Player 23' });
  const { x, y, width, height } = (await cross.boundingBox())!;
  const point = [x + width / 2, y + height / 2] as const;
  await host.mouse.click(...point);
  await expect(host.getByRole('button', { name: 'Player 23 is removed' })).toBeVisible();
  await host.mouse.click(...point);
  await expect(host.getByRole('heading', { name: '24 players have joined' })).toBeVisible();
  // The row goes once the pointer has left the list, and only that one has gone.
  await host.mouse.move(0, 0);
  await expect(host.getByText('Player 23', { exact: true })).toBeHidden();
  await expect(host.getByRole('heading', { name: '24 players have joined' })).toBeVisible();
});
