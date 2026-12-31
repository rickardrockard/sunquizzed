// The login with Google (ADR 0035), with a realm of the same Keycloak as Google: hosting-test.sh
// sets it up and runs this. Keycloak's side first, then the app's own buttons, which go on from
// the registration that the first leaves closed.
import { get } from 'node:https';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  account,
  fillLogin,
  fillRegistration,
  logIn,
  loginError,
  loginUrl,
  newUser,
  serviceToken,
  themeMessage,
} from '../login';

const base = 'https://first-door:8443';
const admin = 'http://keycloak:8080/auth/admin/realms/sunquizzed';
const closed = `${base}/?login=closed`;

async function newPage(browser: Browser, javaScriptEnabled = true) {
  return (await browser.newContext({ javaScriptEnabled })).newPage();
}

/** Who Keycloak has, but for the client's own account. */
async function users(page: Page) {
  const { access_token } = await (await serviceToken(page.request)).json();
  const headers = { Authorization: `Bearer ${access_token}` };
  const all: { id: string; username: string; email?: string; firstName?: string }[] = await (
    await page.request.get(`${admin}/users?max=1000&briefRepresentation=false`, { headers })
  ).json();
  return all.filter((user) => !user.username.startsWith('service-account-'));
}

/** The names of the providers that the user of this name is linked to. */
async function links(page: Page, username: string) {
  const { access_token } = await (await serviceToken(page.request)).json();
  const { id } = (await users(page)).find((user) => user.username === username)!;
  const response = await page.request.get(`${admin}/users/${id}/federated-identity`, {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  return (await response.json()).map((link: { identityProvider: string }) => link.identityProvider);
}

async function choose(page: Page, mode: 'open' | 'closed') {
  const radio = page.locator(`input[value=${mode}]`);
  if (!(await radio.isChecked())) {
    await radio.check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/^Saved\./)).toBeVisible();
  }
}

async function invite(page: Page) {
  await page.getByRole('button', { name: 'Make invite' }).click();
  const link = (await page.locator('dialog .link').textContent())!.trim();
  await page.getByRole('button', { name: 'Done' }).press('Enter');
  await expect(page.locator('dialog')).toHaveCount(0);
  return link;
}

/** Logs in at the stand-in, which the browser is on its way to. */
async function atGoogle(page: Page, who: string) {
  await page.waitForURL(/\/realms\/standin\//);
  await page.locator('#username').fill(who);
  await page.locator('#password').fill('Standin-password');
  await page.locator('#kc-login').click();
}

async function withGoogle(page: Page, who: string) {
  await page.goto(loginUrl(base));
  await page.locator('#social-google').click();
  await atGoogle(page, who);
}

/** The status and address that a path gives, sent as it is written: a browser would tidy it. */
function raw(path: string, cookies: string) {
  return new Promise<string>((resolve, reject) => {
    const options = { host: 'first-door', port: 8443, path, rejectUnauthorized: false };
    get({ ...options, headers: { Cookie: cookies } }, (response) => {
      let body = '';
      response.on('data', (part) => (body += part));
      response.on('end', () =>
        resolve(`${response.statusCode} ${response.headers.location ?? ''}\n${body}`),
      );
    }).on('error', reject);
  });
}

test('@google an account with Google only by invite, and a taken name only by its password', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const chosen = newUser();
  const owner = newUser();
  await page.goto(`${base}/admin`);
  await page.getByLabel('User name').fill(process.env.ADMIN_USERNAME!);
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Log in' }).click();
  // Someone with a password, from before.
  await choose(page, 'open');
  const before = await newPage(browser);
  await logIn(before, base, () => fillRegistration(before, owner.username, owner.password));
  await choose(page, 'closed');
  const count = (await users(page)).length;

  // The button, in both languages, and none on a page that is not https: Google refuses those.
  const looking = await newPage(browser);
  await looking.setViewportSize({ width: 360, height: 800 });
  await looking.goto(loginUrl(base));
  await expect(looking.locator('#social-google')).toHaveText('Log in with Google');
  const authorization = new URL(looking.url());
  await looking.locator('#login-select-toggle').selectOption({ label: 'Swedish (Svenska)' });
  await expect(looking.locator('#social-google')).toHaveText('Logga in med Google');
  authorization.protocol = 'http:';
  authorization.host = 'keycloak:8080';
  authorization.searchParams.set('redirect_uri', 'http://keycloak:8080/api/logged-in');
  await looking.goto(authorization.href);
  await expect(looking.locator('#username')).toBeVisible();
  await expect(looking.locator('#social-google')).toHaveCount(0);

  // Closed: no user is made, however the path is spelled.
  const stranger = await newPage(browser);
  const passed: string[] = [];
  stranger.on('request', (sent) => {
    if (sent.url().includes('first-broker-login')) passed.push(sent.url());
  });
  await withGoogle(stranger, 'one');
  await stranger.waitForURL(closed);
  expect(passed).toHaveLength(1);
  const { pathname, search } = new URL(passed[0]);
  const cookies = (await stranger.context().cookies(`${base}${pathname}`))
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
  const spelled = (part: string) => raw(pathname.replace('first-broker-login', part) + search, cookies);
  for (const part of [
    'first-broker-login',
    'first-broker-login/',
    '/first-broker-login',
    './first-broker-login',
    'x/../first-broker-login',
    'first%2Dbroker%2Dlogin',
    '%66irst-broker-login',
  ]) {
    expect(await spelled(part), part).toMatch(/^302 \/\?login=closed\n/);
  }
  for (const part of ['first-broker-login;a=b', 'First-Broker-Login', '%252Ffirst-broker-login']) {
    expect(await spelled(part), part).toMatch(/^(400|404) /);
  }
  // What else Keycloak's login pages offer, with the same parameters: not the form that goes on.
  for (const part of ['authenticate', 'post-broker-login', 'required-action']) {
    expect(await spelled(part), part).not.toMatch(/action="[^"]*first-broker-login/);
  }
  // Nothing else below "broker/", such as what gives out Google's token.
  for (const path of ['google/token', 'google/link', 'other/login', 'google/endpoint/x']) {
    expect(await raw(`/auth/realms/sunquizzed/broker/${path}`, cookies), path).toMatch(/^404 /);
  }
  expect((await users(page)).length).toBe(count);

  // With an invite: the name is chosen, in an empty field.
  const link = await invite(page);
  const guest = await newPage(browser);
  await guest.goto(link);
  await expect(guest.getByRole('link', { name: 'Register', exact: true })).toBeVisible();
  await withGoogle(guest, 'one');
  const form = new URL((await guest.locator('form').getAttribute('action'))!, base);
  await expect(guest.getByRole('heading')).toHaveText(themeMessage('loginProfileTitle'));
  await expect(guest.getByText(themeMessage('nameSeen'))).toBeVisible();
  await expect(guest.locator('#username')).toHaveValue('');
  await expect(guest.locator('input:not([type=hidden], [type=submit])')).toHaveCount(1);
  await guest.locator('#username').fill(chosen.username);
  await guest.locator('[type=submit]').click();
  await guest.waitForURL(`${base}/`);
  expect(await account(guest.request, base)).toEqual({ username: chosen.username, google: true });
  expect((await users(page)).length).toBe(count + 1);
  const made = (await users(page)).find((user) => user.username === chosen.username)!;
  expect(made.email).toBeUndefined();
  expect(made.firstName).toBeUndefined();
  expect(await links(page, chosen.username)).toEqual(['google']);
  const second = await newPage(browser);
  await second.goto(link);
  await expect(second.getByRole('heading', { name: 'This link does not work' })).toBeVisible();

  // Who knows the step on which the name is chosen still cannot send it elsewhere while closed.
  const replayer = await newPage(browser);
  const blocked: string[] = [];
  replayer.on('request', (sent) => {
    if (sent.url().includes('first-broker-login')) blocked.push(sent.url());
  });
  await withGoogle(replayer, 'three');
  await replayer.waitForURL(closed);
  const own = new URL(blocked[0]);
  // The login page of the same attempt gives a session code.
  const shown = await (
    await replayer.request.get(blocked[0].replace('first-broker-login', 'authenticate'))
  ).text();
  const code = /session_code=([^&"]+)/.exec(shown)?.[1];
  expect(code).toBeTruthy();
  own.searchParams.set('session_code', code!);
  own.searchParams.set('execution', form.searchParams.get('execution')!);
  for (const part of ['authenticate', 'post-broker-login', 'required-action']) {
    const url = own.href.replace('first-broker-login', part);
    await replayer.request.post(url, { form: { username: newUser().username } });
  }
  expect((await users(page)).length).toBe(count + 1);

  // One who is linked logs in while closed, also without scripts, and by the app's hint.
  const again = await newPage(browser, false);
  await withGoogle(again, 'one');
  await again.waitForURL(`${base}/`);
  expect(await account(again.request, base)).toEqual({ username: chosen.username, google: true });
  const hinted = await newPage(browser);
  const login = await hinted.request.get(loginUrl(base), { maxRedirects: 0 });
  await hinted.goto(`${login.headers()['location']}&kc_idp_hint=google`);
  await atGoogle(hinted, 'one');
  await hinted.waitForURL(`${base}/`);
  expect(await account(hinted.request, base)).toEqual({ username: chosen.username, google: true });

  // A taken name is not handed over: its password links Google to it.
  const taker = await newPage(browser);
  await taker.goto(await invite(page));
  await expect(taker.getByRole('link', { name: 'Register', exact: true })).toBeVisible();
  await withGoogle(taker, 'two');
  await taker.locator('#username').fill(owner.username);
  await taker.locator('[type=submit]').click();
  await expect(taker.getByRole('heading')).toHaveText(themeMessage('confirmLinkIdpTitle'));
  await expect(taker.getByText('and Google is linked to it')).toBeVisible();
  await taker.locator('#linkAccount').click();
  await taker.locator('#password').fill('not the password');
  await taker.locator('[type=submit]').click();
  await expect(loginError(taker)).toBeVisible();
  expect(await links(page, owner.username)).toEqual([]);
  expect((await account(taker.request, base))).toBeNull();
  await taker.locator('#password').fill(owner.password);
  await taker.locator('[type=submit]').click();
  await taker.waitForURL(`${base}/`);
  expect(await account(taker.request, base)).toEqual({ username: owner.username, google: true });
  expect(await links(page, owner.username)).toEqual(['google']);
  expect((await users(page)).length).toBe(count + 1);
});

/** Presses "Link Google" and gives the password, up to Keycloak's question whether to link. */
async function pressLink(page: Page, password: string) {
  await page.getByRole('link', { name: 'Link Google' }).click();
  await page.locator('#password').fill(password);
  await page.locator('[type=submit]').click();
  await expect(page.getByRole('heading')).toHaveText('Link Google');
}

test('@google the app links Google by the password, and unlinks it at a new one', async ({
  browser,
  page,
}) => {
  test.setTimeout(150_000);
  const owner = newUser();
  const other = newUser();
  const guestName = newUser().username;
  await page.goto(`${base}/admin`);
  await page.getByLabel('User name').fill(process.env.ADMIN_USERNAME!);
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Log in' }).click();
  await choose(page, 'open');
  const first = await newPage(browser);
  await logIn(first, base, () => fillRegistration(first, owner.username, owner.password));
  const second = await newPage(browser);
  await logIn(second, base, () => fillRegistration(second, other.username, other.password));
  await choose(page, 'closed');

  // A moment on: within the same second a login is as good as a password just given.
  await first.waitForTimeout(2000);
  // Also just after a login, and whatever address asks for it, linking asks for the password.
  const written = new URL(loginUrl(base));
  const asked = await first.request.get(written.href, { maxRedirects: 0 });
  await first.goto(`${asked.headers()['location']}&kc_action=idp_link:google`);
  await expect(first.locator('#password')).toBeVisible();
  expect(await links(page, owner.username)).toEqual([]);

  // A link that someone else sends asks nothing of one who is logged in.
  await first.goto(`${base}/api/login/keycloak?connect=google`);
  await first.waitForURL(`${base}/`);
  expect(await links(page, owner.username)).toEqual([]);

  // Cancelled, then done: the password first, although Keycloak knows who is here.
  await first.goto(`${base}/account`);
  await pressLink(first, owner.password);
  await first.locator('[name=cancel-aia]').click();
  await first.waitForURL(`${base}/account?google=cancelled`);
  await expect(first.getByText('Google was not linked.')).toBeVisible();
  expect(await links(page, owner.username)).toEqual([]);
  await pressLink(first, owner.password);
  await first.locator('[name=continue]').click();
  await atGoogle(first, 'four');
  await first.waitForURL(`${base}/account?google=success`);
  await expect(first.getByText('Log in with Google: on')).toBeVisible();
  expect(await links(page, owner.username)).toEqual(['google']);

  // A Google account that another has: not linked, and the user is told.
  await second.goto(`${base}/account`);
  await pressLink(second, other.password);
  await second.locator('[name=continue]').click();
  await atGoogle(second, 'four');
  await expect(second.getByText(/already linked/)).toBeVisible();
  expect(await links(page, other.username)).toEqual([]);
  expect(await links(page, owner.username)).toEqual(['google']);

  // A new password from the administrator takes the link: Google is then a stranger.
  await page.reload();
  await page.getByRole('button', { name: `Manage ${owner.username}` }).click();
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText('A link to Google is removed.')).toBeVisible();
  // A press in the first moment of a question is not taken as meant for it.
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Yes, reset' }).click();
  await expect(page.locator('dialog .password')).toBeVisible();
  expect(await links(page, owner.username)).toEqual([]);
  const old = await newPage(browser);
  await withGoogle(old, 'four');
  await old.waitForURL(closed);
  await expect(old.getByText(/link Google under/)).toBeVisible();

  // The invite's button. After a deletion, the same Google account is a new one.
  await page.reload();
  const guest = await newPage(browser);
  await guest.goto(await invite(page));
  await guest.getByRole('link', { name: 'Log in with Google' }).click();
  await atGoogle(guest, 'five');
  await guest.locator('#username').fill(guestName);
  await guest.locator('[type=submit]').click();
  await guest.waitForURL(`${base}/`);
  expect(await links(page, guestName)).toEqual(['google']);
  await guest.goto(`${base}/account`);
  await expect(guest.getByText('Log in with Google: on')).toBeVisible();
  await guest.getByRole('button', { name: 'Delete account' }).click();
  await expect(guest.getByText('myaccount.google.com/connections')).toBeVisible();
  await guest.getByRole('button', { name: 'Yes, delete my account' }).click();
  await expect(guest.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible();
  const after = await newPage(browser);
  await withGoogle(after, 'five');
  await after.waitForURL(closed);
});

/** Sets a new password for the user, on the administrator's page, and returns it. */
async function newPassword(page: Page, username: string) {
  await page.reload();
  await page.getByRole('button', { name: `Manage ${username}` }).click();
  await page.getByRole('button', { name: 'Reset password' }).click();
  // A press in the first moment of a question is not taken as meant for it.
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Yes, reset' }).click();
  await expect(page.locator('dialog .password')).toBeVisible();
  return (await page.locator('dialog .password').textContent())!.trim();
}

/** A user with a password, while anyone may register, which is then closed again. */
async function ownerAndAdmin(browser: Browser, page: Page) {
  const owner = newUser();
  await page.goto(`${base}/admin`);
  await page.getByLabel('User name').fill(process.env.ADMIN_USERNAME!);
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Log in' }).click();
  await choose(page, 'open');
  const own = await newPage(browser);
  await logIn(own, base, () => fillRegistration(own, owner.username, owner.password));
  await choose(page, 'closed');
  return owner;
}

/** The user logs in with the password that was set, and chooses one. */
async function takeBack(browser: Browser, username: string, temporary: string, password: string) {
  const page = await newPage(browser);
  await logIn(page, base, async () => {
    await fillLogin(page, username, temporary);
    await page.locator('#password-new').fill(password);
    await page.locator('#password-confirm').fill(password);
    await page.locator('[type=submit]').click();
  });
  return page;
}

test('@google a linking that is finished after a new password does not count', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const owner = await ownerAndAdmin(browser, page);
  // As far as the other provider's login, and there it waits.
  const waiting = await newPage(browser);
  const started = await waiting.request.get(loginUrl(base), { maxRedirects: 0 });
  await waiting.goto(`${started.headers()['location']}&kc_action=idp_link:google`);
  await fillLogin(waiting, owner.username, owner.password);
  await waiting.locator('[name=continue]').click();
  await waiting.waitForURL(/\/realms\/standin\//);

  const temporary = await newPassword(page, owner.username);
  await takeBack(browser, owner.username, temporary, newUser().password);

  await atGoogle(waiting, 'six');
  await waiting.waitForURL(`${base}/?login=relink`);
  await expect(waiting.getByText('The link to Google was removed')).toBeVisible();
  expect(await links(page, owner.username)).toEqual([]);
  expect((await account(waiting.request, base))?.username).toBeUndefined();
});

test('@google a taken name confirmed before a new password gives no link', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const owner = await ownerAndAdmin(browser, page);
  const taker = await newPage(browser);
  await taker.goto(await invite(page));
  await expect(taker.getByRole('link', { name: 'Register', exact: true })).toBeVisible();
  await withGoogle(taker, 'seven');
  await taker.locator('#username').fill(owner.username);
  await taker.locator('[type=submit]').click();
  await taker.locator('#linkAccount').click();
  // The password is taken, and the step that writes the link is held back.
  let next = '';
  await taker.route(/\/login-actions\/first-broker-login/, async (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const response = await route.fetch({ maxRedirects: 0 });
    const location = response.headers()['location'];
    next = location ? new URL(location, base).href : `status ${response.status()}`;
    await route.fulfill({ contentType: 'text/html', body: 'held' });
  });
  await taker.locator('#password').fill(owner.password);
  await taker.locator('#kc-login, [name=login]').click();
  await expect(taker.getByText('held')).toBeVisible();
  await taker.unroute(/\/login-actions\/first-broker-login/);
  expect(next).toContain('after-first-broker-login');
  expect(await links(page, owner.username)).toEqual([]);

  const temporary = await newPassword(page, owner.username);
  const password = newUser().password;
  await takeBack(browser, owner.username, temporary, password);

  await taker.goto(next);
  await taker.waitForURL(`${base}/?login=relink`);
  expect(await links(page, owner.username)).toEqual([]);
  expect((await account(taker.request, base))?.username).toBeUndefined();

  // The user was logged out with it. Their own linking after the reset counts, and Google then logs in.
  const back = await newPage(browser);
  await logIn(back, base, () => fillLogin(back, owner.username, password));
  await back.goto(`${base}/account`);
  await pressLink(back, password);
  await back.locator('[name=continue]').click();
  await atGoogle(back, 'eight');
  await back.waitForURL(`${base}/account?google=success`);
  const again = await newPage(browser);
  await withGoogle(again, 'eight');
  await again.waitForURL(`${base}/`);
  expect((await account(again.request, base))?.username).toBe(owner.username);
});
