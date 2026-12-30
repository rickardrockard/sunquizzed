// Who may register (ADR 0023), as nginx and Keycloak's login page ask it. A step of
// keycloak-test.sh, which sets up the administrator that it chooses the mode with.
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { account, deleteUsers, loginUrl, newUser, userIds } from '../login';

const base = new URL(process.env.BASE_URL!).origin;
const actions = '/auth/realms/sunquizzed/login-actions';

/** Logs `request` in as the administrator, and returns what chooses the mode. */
async function administrator(request: APIRequestContext) {
  const token = async () => {
    const { cookies } = await request.storageState();
    return { 'X-XSRF-TOKEN': cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value };
  };
  await request.get('/api/admin/overview');
  const login = await request.post('/api/admin/login', {
    headers: await token(),
    data: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD },
  });
  expect(login.status()).toBe(204);
  return {
    async choose(mode: 'open' | 'approval' | 'closed') {
      const chosen = await request.put('/api/admin/registration', {
        headers: await token(),
        data: { mode },
      });
      expect(chosen.status()).toBe(204);
    },
    /** The token of a new invite. */
    async invite() {
      const made = await request.post('/api/admin/invites', { headers: await token(), data: {} });
      expect(made.status()).toBe(201);
      return (await made.json()).token as string;
    },
  };
}

/** Opens the login page, and waits until it has asked whether one may register. */
async function openLogin(page: Page) {
  const asked = page.waitForResponse(`${base}/api/registration`);
  await page.goto(loginUrl(base));
  await expect(page.locator('#password')).toBeVisible();
  await asked;
  // The page has acted on that answer before it has another.
  await page.evaluate(async () => (await fetch('/api/registration')).status);
}

const registerLink = (page: Page) => page.locator('#kc-registration a');

/** Presses "Register" and fills the form in, without sending it. */
async function fillIn(page: Page, user: ReturnType<typeof newUser>) {
  await openLogin(page);
  await registerLink(page).click();
  await page.locator('#username').fill(user.username);
  await page.locator('#password').fill(user.password);
  await page.locator('#password-confirm').fill(user.password);
}

/** Where a form on the page would be sent: its path and query. */
async function formAction(page: Page) {
  const action = await page.locator('form').first().getAttribute('action');
  const url = new URL(action!, base);
  return { path: url.pathname, query: url.search };
}

/** Sends a registration to `path`, with the cookies of the page that has the form. */
async function send(page: Page, path: string, user: ReturnType<typeof newUser>) {
  return page.request.post(path, {
    form: { ...user, 'password-confirm': user.password },
    maxRedirects: 0,
  });
}

// Every way to write the path that nginx reads as it, and so passes on to Keycloak.
const spellings = [
  `${actions}/registration`,
  `${actions}/registration/`,
  `${actions}/%72egistration`,
  `${actions}//registration`,
  `${actions}/x/%2e%2e/registration`,
  `${actions}%2Fregistration`,
  `/auth//realms/sunquizzed/login-actions/registration`,
  `/auth/realms/sunquizzed/protocol/%2e%2e/login-actions/registration`,
  `/auth/resources/x/login/%2e%2e/%2e%2e/%2e%2e/realms/sunquizzed/login-actions/registration`,
];
// And those that nginx does not pass on at all.
const unknown = [
  `${actions}/Registration`,
  `${actions}/registration;a=b`,
  `${actions}/registration%3Ba=b`,
  `/auth/realms/sunquizzed/protocol/openid-connect/registrations`,
];

test('when registration is closed, no spelling and no earlier form makes a user @gate', async ({
  page,
  browser,
  request,
}) => {
  const { choose } = await administrator(request);
  const user = newUser();
  try {
    await choose('open');
    await openLogin(page);
    await expect(registerLink(page)).toBeVisible();
    // Forms opened while one may register: by "Register", and by "prompt=create".
    await fillIn(page, user);
    const { query } = await formAction(page);
    const created = await (await browser.newContext()).newPage();
    const first = await created.request.get(loginUrl(base), { maxRedirects: 0 });
    await created.goto(`${first.headers()['location']}&prompt=create`);
    await expect(created.locator('#password-confirm')).toBeVisible();
    const promptCreate = await formAction(created);
    expect(promptCreate.path).toBe(`${actions}/registration`);

    await choose('closed');
    expect((await request.get('/api/registration')).status()).toBe(403);
    for (const path of spellings) {
      for (const response of [
        await page.request.get(path + query, { maxRedirects: 0 }),
        await send(page, path + query, user),
      ]) {
        expect(response.status(), path).toBe(302);
        expect(response.headers()['location'], path).toBe('/?login=closed');
      }
    }
    for (const path of unknown) {
      expect((await send(page, path + query, user)).status(), path).toBe(404);
    }
    const bypass = await send(created, promptCreate.path + promptCreate.query, user);
    expect(bypass.headers()['location']).toBe('/?login=closed');
    // The form of a registration, sent where a login's goes.
    await send(created, `${actions}/authenticate${promptCreate.query}`, user);
    await send(page, `${actions}/authenticate${query}`, user);
    await send(page, `${actions}/required-action${query}`, user);
    await created.context().close();

    await page.locator('[type=submit]').click();
    await expect(page).toHaveURL(`${base}/?login=closed`);
    expect(await userIds(request, [user.username])).toEqual([]);

    await openLogin(page);
    await expect(registerLink(page)).toBeHidden();
    // The form that "prompt=create" shows without "Register", however it is written.
    const login = await page.request.get(loginUrl(base), { maxRedirects: 0 });
    for (const prompt of ['prompt=create', '%70rompt=cr%65ate']) {
      await page.context().clearCookies();
      await page.goto(`${login.headers()['location']}&${prompt}`);
      await expect(page).toHaveURL(`${base}/?login=closed`);
    }
  } finally {
    await choose('open');
    await deleteUsers(request, user.username);
  }
});

test('an invite gets past the gate, which passes on the cookie that holds it @gate', async ({
  page,
  request,
}) => {
  const { choose, invite } = await administrator(request);
  const user = newUser();
  const registration = `${loginUrl(base)}?register=true`;
  try {
    await choose('approval');
    const refused = await page.request.get('/api/registration');
    expect((await refused.json()).code).toBe('invite_needed');
    const gate = await page.request.get(`${actions}/registration`, { maxRedirects: 0 });
    expect(gate.headers()['location']).toBe('/?login=closed');

    await choose('closed');
    // Without an invite the form that "register=true" asks for leads away.
    await page.goto(registration);
    await expect(page).toHaveURL(`${base}/?login=closed`);

    const opened = await page.request.post('/api/invite', { data: { token: await invite() } });
    expect(opened.status()).toBe(200);
    await page.goto(registration);
    await page.locator('#username').fill(user.username);
    await page.locator('#password').fill(user.password);
    await page.locator('#password-confirm').fill(user.password);
    await page.locator('[type=submit]').click();
    await expect(page).toHaveURL(`${base}/`);
    expect(await account(page.request, base)).toMatchObject({ username: user.username });
  } finally {
    await choose('open');
    await deleteUsers(request, user.username);
  }
});
