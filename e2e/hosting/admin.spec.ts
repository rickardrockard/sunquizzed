// The administrator's work with users, which needs the rights and the lock of the realm that
// "keycloak-files" writes. A step of hosting-test.sh.
import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import {
  account,
  fillLogin,
  fillRegistration,
  logIn,
  loginUrl,
  newUser,
  tryPassword,
  userIds,
} from '../login';

const base = new URL(process.env.BASE_URL!).origin;

/** Logs `request` in as the administrator, and returns how it sends a change. */
async function administrator(request: APIRequestContext) {
  const headers = async () => {
    const { cookies } = await request.storageState();
    return { 'X-XSRF-TOKEN': cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value };
  };
  await request.get(`${base}/api/admin/overview`);
  const login = await request.post(`${base}/api/admin/login`, {
    headers: await headers(),
    data: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD },
  });
  expect(login.status()).toBe(204);
  return {
    get: (path: string) => request.get(`${base}/api/admin/${path}`),
    post: async (path: string) =>
      request.post(`${base}/api/admin/${path}`, { headers: await headers() }),
    delete: async (path: string) =>
      request.delete(`${base}/api/admin/${path}`, { headers: await headers() }),
  };
}

/** A browser that has no cookie of an earlier login. */
const stranger = async (browser: Browser) => (await browser.newContext()).request;

test('the administrator unlocks, resets and deletes a user', async ({
  browser,
  page,
  request,
}) => {
  const { username, password } = newUser();
  await logIn(page, base, () => fillRegistration(page, username, password));

  for (let i = 0; i < 6; i++) {
    await tryPassword(await stranger(browser), base, username, 'wrong-password');
  }
  // Locked: the form again, although the password is right.
  expect(await tryPassword(await stranger(browser), base, username, password)).toBe(200);

  const admin = await administrator(await stranger(browser));
  const { users } = await (await admin.get('users')).json();
  const found = users.find((each: { username: string }) => each.username === username);
  expect(found.account).toBe(true);
  expect((await (await admin.get(`users/${found.id}`)).json()).locked).toBe(true);
  expect((await admin.post(`users/${found.id}/unlock`)).status()).toBe(204);
  expect(await tryPassword(await stranger(browser), base, username, password)).toBe(302);

  const reset = await admin.post(`users/${found.id}/password`);
  const temporary = (await reset.json()).password;
  const again = await (await browser.newContext()).newPage();
  await again.goto(loginUrl(base));
  await fillLogin(again, username, temporary);
  await again.locator('#password-new').fill('A-new-password-1');
  await again.locator('#password-confirm').fill('A-new-password-1');
  await again.locator('[type=submit]').click();
  await again.waitForURL(`${base}/`);
  expect(await account(again.request, base)).toMatchObject({ username });

  expect((await admin.delete(`users/${found.id}`)).status()).toBe(204);
  expect(await userIds(request, [username])).toEqual([]);
});
