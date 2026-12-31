// Logs in through the app and Keycloak's own pages, and removes the users afterwards as the app's
// service account may.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { Client } from 'pg';

const realm = 'http://keycloak:8080/auth/realms/sunquizzed';
const clientId = 'sunquizzed';

export const tokenUrl = `${realm}/protocol/openid-connect/token`;
export const clientSecret = () => process.env.KEYCLOAK_CLIENT_SECRET!;

export function newUser() {
  return { username: `e2e-${randomUUID().slice(0, 13)}`, password: `E2e-${randomUUID()}` };
}

export const loginUrl = (base: string) => `${base}/api/login/keycloak`;

/** What Keycloak's pages say for a key of theirs that the theme words. */
export function themeMessage(key: string, language: 'en' | 'sv' = 'en') {
  const file = readFileSync(`/theme-messages/messages_${language}.properties`, 'utf8');
  const found = new RegExp(`^${key}=(.+)$`, 'm').exec(file);
  if (!found) throw new Error(`The theme has no ${key} in ${language}`);
  return found[1];
}

/**
 * Registers with plain requests, which is much cheaper than a browser. `browser` holds the cookies
 * of this one user, who ends up logged in to the app.
 */
export async function register(
  browser: APIRequestContext,
  base: string,
  user: ReturnType<typeof newUser>,
) {
  const unescape = (url: string) => new URL(url.replaceAll('&amp;', '&'), base).href;
  const first = await (await browser.get(loginUrl(base))).text();
  const link = /href="([^"]*\/login-actions\/registration[^"]*)"/.exec(first)![1];
  const form = await (await browser.get(unescape(link))).text();
  const action = /action="([^"]*\/login-actions\/registration[^"]*)"/.exec(form)![1];
  const sent = await browser.post(unescape(action), {
    form: { ...user, 'password-confirm': user.password },
  });
  expect(sent.url()).toBe(`${base}/`);
  expect(await account(browser, base)).toEqual({ username: user.username });
}

/** Sends a user name and password as a new browser would. 302 is a login, 200 the form again. */
export async function tryPassword(
  browser: APIRequestContext,
  base: string,
  username: string,
  password: string,
) {
  const form = await (await browser.get(loginUrl(base))).text();
  const action = /action="([^"]*\/login-actions\/authenticate[^"]*)"/.exec(form)![1];
  const sent = await browser.post(new URL(action.replaceAll('&amp;', '&'), base).href, {
    form: { username, password },
    maxRedirects: 0,
  });
  return sent.status();
}

/** Who the app says is logged in: the body of `/api/account`, or null for a guest. */
export async function account(browser: APIRequestContext, base: string) {
  const response = await browser.get(`${base}/api/account`);
  expect([200, 204]).toContain(response.status());
  const body = response.status() === 204 ? null : await response.json();
  // A guest has no body, unless Google is on.
  return body?.username || body?.lapsed ? body : null;
}

/**
 * Opens a login, lets `fill` act on Keycloak's pages, and waits until the app has the browser
 * back. Returns the address that Keycloak sent it to.
 */
export async function logIn(page: Page, base: string, fill: () => Promise<void>, returnTo = '/') {
  // With a session in Keycloak the return is made while the page is still opening.
  const back = page.waitForRequest((sent) => sent.url().startsWith(`${base}/api/logged-in?`));
  await page.goto(`${loginUrl(base)}?returnTo=${encodeURIComponent(returnTo)}`);
  await fill();
  const callback = new URL((await back).url());
  await page.waitForURL(base + returnTo);
  return callback;
}

/** Logs out as a page of the app does, with the token from the cookie in the header. */
export async function logOut(page: Page, base: string) {
  // The first request of a browser brings the cookie.
  await page.request.get(`${base}/api/account`);
  const token = (await page.context().cookies(base)).find(({ name }) => name === 'XSRF-TOKEN')!;
  return page.request.post(`${base}/api/logout`, { headers: { 'X-XSRF-TOKEN': token.value } });
}

export async function cookie(page: Page, base: string, name: string) {
  return (await page.context().cookies(`${base}/api/logged-in`)).find((each) => each.name === name);
}

export async function fillLogin(page: Page, username: string, password: string) {
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('[type=submit]').click();
}

export async function fillRegistration(page: Page, username: string, password: string) {
  await page.locator('#kc-registration a').click();
  await page.locator('#password-confirm').waitFor();
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#password-confirm').fill(password);
  await page.locator('[type=submit]').click();
}

/** The message that Keycloak shows for a refused user name or password. */
export const loginError = (page: Page) =>
  page.locator('#input-error, #input-error-username, #input-error-password').first();

/** Makes Keycloak ask for a new password at the user's next login, as after a reset. */
export async function demandNewPassword(request: APIRequestContext, username: string) {
  const [id] = await userIds(request, [username]);
  const { access_token } = await (await serviceToken(request)).json();
  const response = await request.put(`${realm.replace('/realms/', '/admin/realms/')}/users/${id}`, {
    headers: { Authorization: `Bearer ${access_token}` },
    data: { requiredActions: ['UPDATE_PASSWORD'] },
  });
  expect(response.status()).toBe(204);
}

/** A token of the client's service account, which may only manage users. */
export function serviceToken(request: APIRequestContext, secret = clientSecret()) {
  return request.post(tokenUrl, {
    form: {
      grant_type: 'client_credentials',
      scope: 'kc-admin-api',
      client_id: clientId,
      client_secret: secret,
    },
  });
}

/**
 * The first account takes the quizzes that have no owner. In a stack without accounts that is the
 * one of a test, which would keep them if the run were stopped before its clean-up, so the tests
 * that log in do not run while such a stack holds quizzes that they did not make.
 */
export async function refuseToTakeQuizzes() {
  const found = await query(
    `SELECT count(*)::int AS n FROM quiz
      WHERE title NOT LIKE ALL ($1) AND NOT EXISTS (SELECT FROM account)`,
    ['E2E %'],
  );
  if (found > 0) {
    throw new Error(
      'Not run: this stack has no account, and it has quizzes that the tests did not make. ' +
        'The first user of a test would take them. Register an account of your own first ' +
        '(press "Log in" on the start page), or test a copy of the stack: see e2e/README.md.',
    );
  }
}

/** How many accounts the app has for these users of Keycloak. */
export async function accounts(subjects: string[]) {
  return query('SELECT count(*)::int AS n FROM account WHERE subject = ANY($1)', subjects);
}

async function query(sql: string, subjects: string[]): Promise<number> {
  // The connection settings come from the PG* environment variables.
  const client = new Client({ connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    const { rows } = await client.query(sql, [subjects]);
    return rows[0]?.n;
  } finally {
    await client.end();
  }
}

/** The ids in Keycloak of the users with these names; unknown names are left out. */
export async function userIds(request: APIRequestContext, usernames: string[]) {
  const { access_token } = await (await serviceToken(request)).json();
  const users = `${realm.replace('/realms/', '/admin/realms/')}/users`;
  const headers = { Authorization: `Bearer ${access_token}` };
  const found = await Promise.all(
    usernames.map(async (username) => {
      const response = await request.get(users, { headers, params: { username, exact: true } });
      expect(response.status()).toBe(200);
      return (await response.json()) as { id: string }[];
    }),
  );
  return found.flatMap((list) => list.map(({ id }) => id));
}

/**
 * Removes the users from Keycloak, and their accounts from the app. The first account takes the
 * quizzes that have no owner, so what these accounts hold is not all theirs: only quizzes named as
 * the tests name theirs are removed, and the rest are left without an owner again.
 */
export async function deleteUsers(request: APIRequestContext, ...usernames: string[]) {
  const ids = await userIds(request, usernames);
  const { access_token } = await (await serviceToken(request)).json();
  await Promise.all(
    ids.map(async (id) => {
      const response = await request.delete(
        `${realm.replace('/realms/', '/admin/realms/')}/users/${id}`,
        { headers: { Authorization: `Bearer ${access_token}` } },
      );
      expect(response.status()).toBe(204);
    }),
  );
  // Saved games go first, while they still say whose they are.
  const them = '(SELECT id FROM account WHERE subject = ANY($1))';
  await query(
    `DELETE FROM game USING played_quiz
      WHERE played_quiz.id = played_quiz_id AND title LIKE 'E2E %' AND (host_id IN ${them}
        OR game.id IN (SELECT game_id FROM game_result WHERE account_id IN ${them}))`,
    ids,
  );
  await query(
    `DELETE FROM played_quiz WHERE title LIKE 'E2E %'
      AND NOT EXISTS (SELECT FROM game WHERE played_quiz_id = played_quiz.id) AND $1::text[] IS NOT NULL`,
    ids,
  );
  const theirs = `owner_id IN ${them}`;
  await query(`DELETE FROM quiz WHERE title LIKE 'E2E %' AND ${theirs}`, ids);
  await query(`UPDATE quiz SET owner_id = NULL WHERE ${theirs}`, ids);
  await query('DELETE FROM account WHERE subject = ANY($1)', ids);
}
