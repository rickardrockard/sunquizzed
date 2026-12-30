import { expect, test } from '@playwright/test';
import {
  account,
  deleteUsers,
  fillLogin,
  fillRegistration,
  logIn,
  loginUrl,
  logOut,
  newUser,
} from '../login';

// Only with TRUSTED_PROXY: without it Keycloak takes the pages to be http, and a login fails.
const trusted = process.env.PROXY_TEST_TRUSTED === 'true';
const proxied = 'https://first-door:8443';

test('a user registers, logs out and logs in through the HTTPS proxy', async ({
  page,
  request,
}) => {
  test.skip(!trusted, 'a login behind an HTTPS proxy needs TRUSTED_PROXY');
  const { username, password } = newUser();
  try {
    // The return to the app is to the address that the browser used.
    await logIn(page, proxied, () => fillRegistration(page, username, password), '/quizzes');

    expect(await account(page.request, proxied)).toEqual({ username });
    const cookies = await page.context().cookies();
    expect(cookies.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['sunquizzed-session', 'sunquizzed-login', 'XSRF-TOKEN']),
    );
    expect(cookies.filter((cookie) => !cookie.secure)).toEqual([]);

    expect((await logOut(page, proxied)).status()).toBe(204);
    expect(await account(page.request, proxied)).toBeNull();
    await page.goto(loginUrl(proxied));
    await fillLogin(page, username, password);
    await page.waitForURL(`${proxied}/`);
    expect(await account(page.request, proxied)).toEqual({ username });
  } finally {
    await deleteUsers(request, username);
  }
});
