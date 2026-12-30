import { expect, type Browser, type Page } from '@playwright/test';
import { test } from '../host';
import { createGame, subscribe, type TestGame } from '../live-game';
import { account, deleteUsers, logOut, newUser, register } from '../login';

// How a player with an account gets into a game: the pages and the backend together.
const base = new URL(process.env.BASE_URL!).origin;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };

let game: TestGame;
let user: ReturnType<typeof newUser>;

test.beforeEach(async ({ request }) => {
  game = await createGame(request);
  user = newUser();
});
test.afterEach(async ({ request }) => {
  await deleteUsers(request, user.username);
  await game.remove();
});

async function phone(browser: Browser) {
  const context = await browser.newContext(PHONE);
  return context.newPage();
}

async function join(page: Page, nickname: string) {
  await page.getByLabel('Nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join', exact: true }).click();
}

const inTheGame = (page: Page) =>
  expect(page.getByRole('heading', { level: 1 })).toHaveText('You’re in!');

/** The next answer to a join never arrives, although the server has done what was asked. */
const loseNextAnswer = (page: Page) =>
  page.route(
    '**/api/games/*/players',
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );

/** How many are in the game, as the host sees it. */
const players = async (host: Page) => (await subscribe(host, game.host)).state.playerCount;

/** The games that the account of this page is in. */
async function running(page: Page) {
  const response = await page.request.get('/api/games');
  expect(response.status()).toBe(200);
  return (await response.json()).games.map((each: { pin: string; role: string }) => [
    each.pin,
    each.role,
  ]);
}

test('a player with an account has one place, whatever is lost and from every browser', async ({
  browser,
  page: host,
  request,
}) => {
  await host.goto('/');
  const first = await phone(browser);
  await register(first.request, base, user);
  await first.goto(`/play/${game.pin}`);
  await expect(first.getByText(`Logged in as ${user.username}.`)).toBeVisible();

  await loseNextAnswer(first);
  await join(first, 'Anna');
  await expect(first.getByText('You will not be added twice.')).toBeVisible();
  await first.getByRole('button', { name: 'Join', exact: true }).click();
  await inTheGame(first);
  expect(await players(host)).toBe(1);
  expect(await running(first)).toEqual([[game.pin, 'player']]);

  // Logged in on another device, and another nickname typed: still Anna.
  const second = await phone(browser);
  await second.goto(`/play/${game.pin}`);
  await second.getByRole('link', { name: 'Log in', exact: true }).click();
  await second.locator('#username').fill(user.username);
  await second.locator('#password').fill(user.password);
  await second.locator('[type=submit]').click();
  await expect(second.getByText(`Logged in as ${user.username}.`)).toBeVisible();
  await join(second, 'Else');
  await inTheGame(second);
  await expect(second.getByText('Anna', { exact: true })).toBeVisible();
  expect(await players(host)).toBe(1);

  // The game is in the player's history once it is over.
  const command = async (path: string, data?: object) =>
    expect(
      (
        await request.post(`/api/games/${game.pin}/${path}`, {
          data,
          headers: { 'Game-Token': game.host },
        })
      ).status(),
    ).toBe(204);
  await command('advance', { state: 'LOBBY', questionNumber: 0 });
  // The first option is the correct one. The only player's answer closes the question.
  const option = first.locator('button.answer').first();
  // A tap that comes just as the options appear picks nothing.
  await expect(async () => {
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true', { timeout: 100 });
  }).toPass();
  await first.getByRole('button', { name: /^Send/ }).click();
  await expect
    .poll(async () => (await subscribe(host, game.host)).state.state)
    .toBe('QUESTION_CLOSED');
  await command('finish');
  await expect(async () => {
    const history = await (await first.request.get('/api/results/played')).json();
    expect(history.games).toEqual([expect.objectContaining({ place: 1, correct: 1 })]);
  }).toPass();
});

test('a guest who logs in after a lost answer keeps the place, now as the account', async ({
  browser,
  page: host,
}) => {
  await host.goto('/');
  // The account is made in another browser: this phone is a guest's so far.
  const elsewhere = await phone(browser);
  await register(elsewhere.request, base, user);
  const page = await phone(browser);
  await page.goto(`/play/${game.pin}`);
  await expect(page.getByText('No account is needed to play.')).toBeVisible();
  await loseNextAnswer(page);
  await join(page, 'Bosse');
  await expect(page.getByText('You will not be added twice.')).toBeVisible();
  expect(await running(elsewhere)).toEqual([]);

  await page.getByRole('link', { name: 'Log in', exact: true }).click();
  await page.locator('#username').fill(user.username);
  await page.locator('#password').fill(user.password);
  await page.locator('[type=submit]').click();
  await expect(page.getByText(`Logged in as ${user.username}.`)).toBeVisible();
  await expect(page.getByLabel('Nickname')).toHaveValue('Bosse');
  await page.getByRole('button', { name: 'Join', exact: true }).click();

  await inTheGame(page);
  expect(await players(host)).toBe(1);
  expect(await running(elsewhere)).toEqual([[game.pin, 'player']]);
});

test('a login that has ended gives no guest’s place unless the player chooses it', async ({
  browser,
  page: host,
}) => {
  await host.goto('/');
  const page = await phone(browser);
  await register(page.request, base, user);
  await page.goto(`/play/${game.pin}`);
  await expect(page.getByText(`Logged in as ${user.username}.`)).toBeVisible();
  // As after 12 hours: the page still shows the user.
  await page.context().clearCookies({ name: 'sunquizzed-session' });

  await join(page, 'Cy');

  await expect(page.getByText('Your login has ended, so you have not joined yet.')).toBeVisible();
  expect(await players(host)).toBe(0);
  await page.getByRole('button', { name: 'Play as a guest' }).click();
  await inTheGame(page);
  expect(await players(host)).toBe(1);
});

test('logging in gives back the game, the nickname and the history', async ({
  browser,
  page: host,
  request,
  asHost,
}) => {
  await host.goto('/');
  const phonePage = await phone(browser);
  await register(phonePage.request, base, user);
  await phonePage.goto(`/play/${game.pin}`);
  await join(phonePage, 'Dee');
  await inTheGame(phonePage);

  // The host on another computer, which has nothing of the game: on the start page it is there, and
  // it comes without moving the PIN field.
  const elsewhere = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await asHost(elsewhere);
  const second = await elsewhere.newPage();
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await second.route('**/api/games', async (route) => {
    await held;
    await route.continue();
  });
  await second.goto('/');
  await expect(second.getByRole('button', { name: 'Log out' })).toBeVisible();
  const before = await second.getByLabel('PIN').boundingBox();
  answer();
  // The host of this worker may have other games running, which are then in a list.
  const back = second.locator('.lead .continue');
  await expect(back).toBeVisible();
  expect(await second.getByLabel('PIN').boundingBox()).toEqual(before);
  await second.goto(`/host/${game.pin}`);
  await expect(second.getByRole('heading', { name: 'Waiting for players' })).toBeVisible();

  const command = async (path: string, data?: object) =>
    expect(
      (
        await request.post(`/api/games/${game.pin}/${path}`, {
          data,
          headers: { 'Game-Token': game.host },
        })
      ).status(),
    ).toBe(204);
  await command('advance', { state: 'LOBBY', questionNumber: 0 });
  const option = phonePage.locator('button.answer').first();
  await expect(async () => {
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true', { timeout: 100 });
  }).toPass();
  await phonePage.getByRole('button', { name: /^Send/ }).click();
  await expect
    .poll(async () => (await subscribe(host, game.host)).state.state)
    .toBe('QUESTION_CLOSED');
  await command('finish');

  // The next game has the nickname filled in.
  await phonePage.goto('/play');
  await expect(phonePage.getByLabel('Nickname')).toHaveValue('Dee');
  await expect(async () => {
    await phonePage.goto('/history');
    await expect(phonePage.locator('a.game')).toHaveCount(1, { timeout: 1000 });
  }).toPass();
  await expect(phonePage).toHaveTitle('Your games · Sunquizzed');
  await expect(phonePage.locator('a.game')).toContainText('1 of 1 correct');
  await phonePage.locator('a.game').click();
  await expect(phonePage.getByText('Your answer')).toBeVisible();
  await expect(phonePage.getByText('Correct answer')).toBeVisible();

  // The player deletes the account: the host keeps the place, without the name.
  await phonePage.goto('/account');
  await phonePage.getByRole('button', { name: 'Delete account', exact: true }).click();
  await phonePage.getByRole('button', { name: 'Yes, delete my account' }).click();
  await expect(phonePage.getByRole('heading', { level: 1 })).toHaveText('Your account is deleted');
  expect(await account(phonePage.request, base)).toBeNull();
  await second.goto('/history/hosted');
  await second.locator('a.game').first().click();
  await expect(second.getByText('Deleted account', { exact: true })).toBeVisible();
  await elsewhere.close();
});

// The page holds the CSRF token from before it asked who is here, and every login replaces it.
test('a login made while a deletion is being confirmed keeps both accounts', async ({
  browser,
  request,
}) => {
  const other = newUser();
  const page = await phone(browser);
  await register(page.request, base, user);
  await page.goto('/account');
  await page.getByRole('button', { name: 'Delete account', exact: true }).click();
  const tab = await page.context().newPage();
  // Answered as the first user, and delivered when the second one is logged in.
  await page.route(
    '**/api/account',
    async (route) => {
      const response = await route.fetch();
      expect((await logOut(tab, base)).status()).toBe(204);
      await register(page.context().request, base, other);
      await route.fulfill({ response });
    },
    { times: 1 },
  );

  const refused = page.waitForResponse((each) => each.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Yes, delete my account' }).click();

  expect((await refused).status()).toBe(403);
  expect(await account(page.request, base)).toEqual({ username: other.username });
  await expect(page.getByRole('heading', { name: 'Somebody else is now logged in' })).toBeVisible();
  await deleteUsers(request, other.username);
});

