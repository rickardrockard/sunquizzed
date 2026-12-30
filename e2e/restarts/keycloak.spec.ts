// The steps of keycloak-test.sh, which runs one at a time, in this order. /state is kept between
// them.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  account,
  cookie,
  fillLogin,
  fillRegistration,
  logIn,
  loginError,
  loginUrl,
  logOut,
  newUser,
  register,
  serviceToken,
} from '../login';

const base = new URL(process.env.BASE_URL!).origin;
const username = process.env.TEST_USER!;
const password = 'E2e-first-password';
const newPassword = 'E2e-second-password';

test('register @register', async ({ page }) => {
  await logIn(page, base, () => fillRegistration(page, username, password));
  await page.context().storageState({ path: '/state/session.json' });

  // Keycloak knows the browser again without a password.
  await logIn(page, base, async () => {});
});

test.describe('after the reset', () => {
  test.use({ storageState: '/state/session.json' });

  test('the session is over and the password is temporary @reset', async ({ page }) => {
    await logIn(page, base, async () => {
      // A login that still had its session would not ask.
      await fillLogin(page, username, password);
      await expect(loginError(page)).toBeVisible();
      await fillLogin(page, username, process.env.TEMPORARY_PASSWORD!);
      await page.locator('#password-new').fill(newPassword);
      await page.locator('#password-confirm').fill(newPassword);
      await page.locator('[type=submit]').click();
    });

    expect(await account(page.request, base)).toEqual({ username });
  });
});

test('the new secret works, the old one does not, and users are kept @secrets', async ({
  page,
  request,
}) => {
  expect((await serviceToken(request)).status()).toBe(200);
  expect((await serviceToken(request, 'sunquizzed-dev-only')).status()).toBe(401);

  await logIn(page, base, () => fillLogin(page, username, newPassword));
  expect(await account(page.request, base)).toEqual({ username });
});

// While Keycloak still answers: a host who is logged in goes on without it.
test('a host logs in @host', async ({ playwright }) => {
  const browser = await playwright.request.newContext();
  await register(browser, base, newUser());
  await browser.storageState({ path: '/state/host.json' });
  await browser.dispose();
});

// The next two have a restart of the backend between them: it forgets the sessions, and the logins
// that are under way.
test('a login is under way, with the login of another user before it @before-restart', async ({
  browser,
  context,
  page,
}) => {
  // Someone whose login stays behind in the browser: only the cookie of the app is kept.
  const earlier = await (await browser.newContext()).newPage();
  await logIn(earlier, base, () => fillLogin(earlier, username, newPassword));
  await context.addCookies([(await cookie(earlier, base, 'sunquizzed-login'))!]);
  await earlier.context().close();

  await page.goto(loginUrl(base));
  await expect(page.locator('#password')).toBeVisible();
  await context.storageState({ path: '/state/halfway.json' });
  writeFileSync('/state/halfway.url', page.url());
});

test.describe('after the restart', () => {
  test.use({ storageState: '/state/halfway.json' });

  test('a login that fails replaces the cookie, so that logging out ends it @after-restart', async ({
    context,
    page,
  }) => {
    const old = (await cookie(page, base, 'sunquizzed-login'))!.value;
    const back = page.waitForRequest((sent) => sent.url().startsWith(`${base}/api/logged-in?`));

    await page.goto(readFileSync('/state/halfway.url', 'utf8'));
    await fillLogin(page, username, newPassword);

    const session = new URL((await back).url()).searchParams.get('session_state')!;
    await page.waitForURL(`${base}/?login=failed`);
    expect(session).not.toBe(old);
    expect((await cookie(page, base, 'sunquizzed-login'))!.value).toBe(session);
    expect(await account(page.request, base)).toEqual({ lapsed: true });
    await context.storageState({ path: '/state/lapsed.json' });

    expect((await logOut(page, base)).status()).toBe(204);
    await page.goto(loginUrl(base));
    await expect(page.locator('#password')).toBeVisible();
  });
});

test.describe('without Keycloak', () => {
  test.use({ storageState: '/state/lapsed.json' });

  test('the app is served, a login leads back and a logout says so @down', async ({
    page,
    request,
  }) => {
    await page.goto(loginUrl(base));

    await expect(page).toHaveURL(`${base}/?login=failed`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const submitted = await request.post('/auth/realms/sunquizzed/login-actions/authenticate', {
      form: { username, password },
      maxRedirects: 0,
    });
    expect(submitted.status()).toBe(302);
    expect(submitted.headers()['location']).toBe('/?login=failed');

    const started = Date.now();
    const response = await logOut(page, base);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(response.status()).toBe(503);
    expect((await response.json()).code).toBe('login_unavailable');
    expect(await account(page.request, base)).toEqual({ lapsed: true });
  });
});

// No one can be a host then, but the app runs, and answers a player.
test('without Keycloak a guest is told nothing is wrong @down-from-start', async ({ page }) => {
  await page.goto(loginUrl(base));

  await expect(page).toHaveURL(`${base}/?login=failed`);
  await expect(page.getByRole('alert')).toContainText('Logging in did not work.');
  expect(await account(page.request, base)).toBeNull();

  await page.goto('/play/000000');
  await page.locator('#nickname').fill('Bo');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByRole('alert')).toContainText('There is no game with that PIN.');
});
