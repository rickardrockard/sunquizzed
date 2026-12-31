import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  cookie,
  deleteUsers,
  fillLogin,
  fillRegistration,
  newUser,
  refuseToTakeQuizzes,
} from '../login';

// The pages around logging in, as a user meets them. Each test registers a user of its own.
const base = new URL(process.env.BASE_URL!).origin;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };

let user: ReturnType<typeof newUser>;

test.beforeAll(refuseToTakeQuizzes);
test.beforeEach(() => {
  user = newUser();
});
test.afterEach(async ({ request }) => {
  await deleteUsers(request, user.username);
});

const logInLink = (page: Page) => page.getByRole('link', { name: 'Log in', exact: true });
const logOutButton = (page: Page) => page.getByRole('button', { name: 'Log out' });

/** Ends the app's login, as after 12 hours: Keycloak and the app's memory of it stay. */
const lapse = (page: Page) => page.context().clearCookies({ name: 'sunquizzed-session' });

/** Registers, or with `again` logs in as who has registered before. */
async function register(page: Page, who = user, again = false) {
  await logInLink(page).click();
  await (again ? fillLogin : fillRegistration)(page, who.username, who.password);
}

test('a guest is led to the login and back to the page that needs it', async ({ page }) => {
  await page.goto('/quizzes');
  await expect(page.getByRole('heading', { name: 'Log in to see your quizzes' })).toBeVisible();

  await register(page);

  await expect(page).toHaveURL(`${base}/quizzes`);
  await expect(page.getByText('You have no quizzes yet.')).toBeVisible();
});

test('going back after registering does not say that the login failed', async ({ page }) => {
  await page.goto('/');
  await register(page);
  await expect(logOutButton(page)).toBeVisible();

  // Back to the used page of Keycloak, which sends the browser on to the app.
  await page.goBack();

  await expect(page).toHaveURL(`${base}/`);
  await expect(logOutButton(page)).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('a login that ends while a quiz is edited is made in a new tab, and nothing is lost', async ({
  page,
  context,
}) => {
  await page.goto('/quizzes');
  await register(page);
  const title = `E2E Login ${randomUUID()}`;
  await page.getByLabel('Title of a new quiz').fill(title);
  await page.getByRole('button', { name: 'Create quiz' }).click();
  await page.getByRole('link', { name: title, exact: true }).click();
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: /True or false A question/ }).click();
  const sentence = page.getByRole('textbox', { name: 'Write your question or a text' });
  await sentence.fill('Kept while logging in?');
  await page.getByRole('button', { name: 'Right: answer A' }).click();

  await lapse(page);
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Your login has ended.' })).toBeVisible();

  const opened = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Log in in a new tab' }).click();
  // Keycloak still knows the browser, so nothing is asked.
  const tab = await opened;
  await expect(tab.getByRole('heading', { name: 'You are logged in' })).toBeVisible();
  await tab.close();

  await page.getByRole('button', { name: 'Save question' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Kept while logging in?' })).toBeVisible();
});

test('a lapsed login is offered to be renewed or left, and logging out forgets the games', async ({
  browser,
}) => {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto('/');
  await register(page);
  await expect(page.getByText(`Logged in as ${user.username}.`)).toBeVisible();

  await lapse(page);
  await page.goto('/play/482913');
  await expect(page.getByText('Your login has ended.')).toBeVisible();
  await expect(logInLink(page)).toBeVisible();

  await page.goto('/');
  await expect(logInLink(page)).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sunquizzed.token.player.482913', 'x'));
  await logOutButton(page).click();
  await expect(page.getByRole('status')).toHaveText('You are logged out.');
  expect(
    await page.evaluate(() => localStorage.getItem('sunquizzed.token.player.482913')),
  ).toBeNull();
  expect(await cookie(page, base, 'sunquizzed-login')).toBeUndefined();

  // The next person at the device is asked for a password.
  await logInLink(page).click();
  await fillLogin(page, user.username, user.password);
  await expect(logOutButton(page)).toBeVisible();
  await context.close();
});

test('the pages of Keycloak open in the language chosen in the app', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Language' }).click();
  await page.getByRole('button', { name: 'Svenska' }).click();

  await page.getByRole('link', { name: 'Logga in' }).click();

  await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
});

test('who is logged in arrives without moving anything that can be pressed', async ({
  browser,
}) => {
  const context = await browser.newContext(PHONE);
  const page = await context.newPage();
  await page.goto('/');
  await register(page);
  await expect(logOutButton(page)).toBeVisible();

  for (const [path, held] of [
    ['/', ['button[type=submit]', 'a[href="/quizzes"]', '#pin']],
    ['/play/482913', ['button[type=submit]', '#nickname', '#pin']],
  ] as const) {
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/api/account', async (route) => {
      await waiting;
      await route.continue();
    });
    const places = () => Promise.all(held.map((each) => page.locator(each).boundingBox()));
    await page.goto(path);
    await expect(page.locator(held[0])).toBeVisible();
    // The start page also waits for the server to say that it is there.
    await page.waitForTimeout(500);
    const before = await places();

    release();
    await expect(page.getByText(`Logged in as ${user.username}.`)).toBeVisible();

    expect(await places()).toEqual(before);
    await page.unroute('**/api/account');
  }
  await context.close();
});

test('a tab that somebody else now uses keeps what was typed, out of sight, for its owner', async ({
  page,
  context,
}) => {
  const other = newUser();
  await page.goto('/quizzes');
  await register(page);
  const title = `E2E Away ${randomUUID()}`;
  await page.getByLabel('Title of a new quiz').fill(title);

  const second = await context.newPage();
  await second.goto('/');
  await logOutButton(second).click();
  await expect(second.getByRole('status')).toHaveText('You are logged out.');
  await register(second, other);
  await expect(second.getByText(`Logged in as ${other.username}.`)).toBeVisible();

  // A headless browser does not tell the page that it is looked at again.
  const comeBack = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.bringToFront();
  await comeBack();
  await expect(page.getByRole('heading', { name: 'Somebody else is now logged in' })).toBeVisible();
  await expect(page.getByLabel('Title of a new quiz')).toBeHidden();

  await logOutButton(second).click();
  await register(second, user, true);
  await expect(second.getByText(`Logged in as ${user.username}.`)).toBeVisible();
  await comeBack();

  await expect(page.getByLabel('Title of a new quiz')).toHaveValue(title);
  await deleteUsers(second.request, other.username);
});

test('a logout whose answer is lost leaves no game behind', async ({ page }) => {
  await page.goto('/');
  await register(page);
  await expect(logOutButton(page)).toBeVisible();
  await page.evaluate(() => localStorage.setItem('sunquizzed.token.host.482913', 'x'));
  await page.route('**/api/logout', async (route) => {
    await route.fetch();
    await route.abort();
  });

  await logOutButton(page).click();

  await expect(page.getByRole('status')).toHaveText('You are logged out.');
  expect(
    await page.evaluate(() => localStorage.getItem('sunquizzed.token.host.482913')),
  ).toBeNull();
});
