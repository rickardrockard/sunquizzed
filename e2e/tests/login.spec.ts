import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import {
  account,
  accounts,
  cookie,
  deleteUsers,
  demandNewPassword,
  fillLogin,
  fillRegistration,
  logIn,
  loginError,
  loginUrl,
  logOut,
  newUser,
  refuseToTakeQuizzes,
  register,
  themeMessage,
  tryPassword,
  userIds,
} from '../login';

const base = new URL(process.env.BASE_URL!).origin;

test.beforeAll(refuseToTakeQuizzes);

test('a new user registers, and then logs in again from another browser', async ({
  browser,
  page,
  request,
}) => {
  const { username, password } = newUser();
  try {
    expect(await account(page.request, base)).toBeNull();

    const callback = await logIn(
      page,
      base,
      () => fillRegistration(page, username, password),
      '/quizzes',
    );

    expect(await account(page.request, base)).toEqual({ username });
    const ids = await userIds(request, [username]);
    expect(await accounts(ids)).toBe(1);
    // The cookie that outlives the session names the session of Keycloak that this login made.
    const remembered = await cookie(page, base, 'sunquizzed-login');
    expect(remembered!.value).toBe(callback.searchParams.get('session_state'));
    expect(remembered).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
    expect(await cookie(page, base, 'sunquizzed-session')).toMatchObject({ httpOnly: true });

    const other = await (await browser.newContext()).newPage();
    await logIn(other, base, async () => {
      await fillLogin(other, username, 'not the password');
      await expect(loginError(other)).toBeVisible();
      await fillLogin(other, username, password);
    });
    expect(await account(other.request, base)).toEqual({ username });
    expect(await accounts(ids)).toBe(1);
    await other.context().close();
  } finally {
    await deleteUsers(request, username);
  }
});

test('logging out ends the login in Keycloak too, with and without a session', async ({
  context,
  page,
  request,
}) => {
  const { username, password } = newUser();
  const asksForThePassword = async () => {
    await page.goto(loginUrl(base));
    await expect(page.locator('#password')).toBeVisible();
    await fillLogin(page, username, password);
    await page.waitForURL(`${base}/`);
  };
  try {
    await logIn(page, base, () => fillRegistration(page, username, password));
    // While Keycloak knows the browser, it asks nothing.
    await logIn(page, base, async () => {});

    expect((await logOut(page, base)).status()).toBe(204);
    expect(await account(page.request, base)).toBeNull();
    await asksForThePassword();

    // The app's session is over, as after 12 hours.
    await context.clearCookies({ name: 'sunquizzed-session' });
    expect(await account(page.request, base)).toEqual({ lapsed: true });
    expect((await logOut(page, base)).status()).toBe(204);
    expect(await account(page.request, base)).toBeNull();
    await asksForThePassword();
  } finally {
    await deleteUsers(request, username);
  }
});

// Keycloak treats the two ways differently: tabs opened at the same moment share one login in it.
for (const opened of ['one after the other', 'at the same moment']) {
  test(`two tabs opened ${opened} both end up logged in`, async ({ context, page, request }) => {
    // Read at the start, so that a theme without it is noticed at once.
    const tookTooLong = themeMessage('loginTimeout');
    const user = newUser();
    try {
      const elsewhere = await context.browser()!.newContext();
      await register(elsewhere.request, base, user);
      await elsewhere.close();
      const second = await context.newPage();
      const tabs = [page, second];
      if (opened === 'at the same moment') {
        await Promise.all(tabs.map((tab) => tab.goto(loginUrl(base))));
      } else {
        for (const tab of tabs) await tab.goto(loginUrl(base));
      }

      // Keycloak may send a tab on while, or before, it is filled; then there is no form left.
      await Promise.all(
        tabs.map(async (tab) => {
          await tab
            .locator('#username')
            .fill(user.username, { timeout: 5_000 })
            .then(() => tab.locator('#password').fill(user.password, { timeout: 5_000 }))
            .catch(() => {});
        }),
      );
      // Sent at the very same moment.
      await Promise.all(
        tabs.map((tab) =>
          tab
            .locator('[type=submit]')
            .click({ timeout: 5_000 })
            .catch(() => {}),
        ),
      );

      // Neither tab is asked for the password again, or told that it failed.
      for (const tab of tabs) {
        await tab.waitForURL(`${base}/`, { timeout: 10_000 });
        await expect(tab.getByText(tookTooLong)).toBeHidden();
      }
      expect(await account(page.request, base)).toEqual({ username: user.username });
      expect(await account(second.request, base)).toEqual({ username: user.username });
      // Nothing failed, so the next login asks for no password.
      await logIn(page, base, async () => {});
    } finally {
      await deleteUsers(request, user.username);
    }
  });
}

test('a login that really took too long says so', async ({ context, page, request }) => {
  const user = newUser();
  try {
    const elsewhere = await context.browser()!.newContext();
    await register(elsewhere.request, base, user);
    await elsewhere.close();
    await page.goto(loginUrl(base));
    // As when Keycloak has forgotten the login that the page belongs to.
    await context.clearCookies({ name: 'AUTH_SESSION_ID' });
    await fillLogin(page, user.username, user.password);

    // The app is asked first: nobody is logged in.
    await expect(page.getByText(themeMessage('loginTimeout'))).toBeVisible({ timeout: 10_000 });
    await fillLogin(page, user.username, user.password);
    await page.waitForURL(`${base}/`);
  } finally {
    await deleteUsers(request, user.username);
  }
});

test('the fifth wrong password locks the name for a minute, and then it ends', async ({
  playwright,
  request,
}) => {
  test.setTimeout(150_000);
  const user = newUser();
  const contexts: Awaited<ReturnType<typeof playwright.request.newContext>>[] = [];
  const fresh = async () => {
    contexts.push(await playwright.request.newContext());
    return contexts.at(-1)!;
  };
  const rightPassword = async () => tryPassword(await fresh(), base, user.username, user.password);
  // More than a second apart: two quicker ones lock at once, whatever their number.
  const guess = async (times: number) => {
    for (let i = 0; i < times; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      expect(await tryPassword(await fresh(), base, user.username, 'not the password')).toBe(200);
    }
  };
  try {
    await register(await fresh(), base, user);
    await guess(4);
    expect(await rightPassword()).toBe(302);
    // That success started the count again.
    await guess(5);
    const locked = Date.now();
    expect(await rightPassword()).toBe(200);

    await expect.poll(rightPassword, { timeout: 90_000, intervals: [2_000] }).toBe(302);
    const waited = (Date.now() - locked) / 1000;
    expect(waited).toBeGreaterThan(50);
    expect(waited).toBeLessThan(75);
  } finally {
    await deleteUsers(request, user.username);
    await Promise.all(contexts.map((browser) => browser.dispose()));
  }
});

for (const language of ['en', 'sv'] as const) {
  test(`a refused password says the same whatever the reason, ${language}`, async ({
    context,
    page,
    request,
  }) => {
    const message = themeMessage('invalidUserMessage', language);
    const user = newUser();
    const shown = async (username: string | null) => {
      if (username !== null) await page.locator('#username').fill(username);
      await page.locator('#password').fill('not the password');
      await page.locator('#kc-login').click();
      await page.waitForLoadState();
      await expect(loginError(page)).toHaveText(message);
    };
    try {
      const elsewhere = await context.browser()!.newContext();
      await register(elsewhere.request, base, user);
      await elsewhere.close();

      await page.goto(`${loginUrl(base)}?language=${language}`);
      await shown('nobody-of-that-name');
      await shown(user.username);
      // Keycloak now knows the browser, and its page the name: the message has another key there.
      await fillLogin(page, user.username, user.password);
      await page.waitForURL(`${base}/`);
      await context.addCookies([{ name: 'sunquizzed-ask', value: '1', url: `${base}/api/` }]);
      await page.goto(`${loginUrl(base)}?language=${language}`);
      await expect(page.locator('#username')).toBeHidden();
      // Wrong, and then, after the fifth, locked.
      for (let i = 0; i < 7; i++) await shown(null);
    } finally {
      await deleteUsers(request, user.username);
    }
  });
}

for (const language of ['en', 'sv'] as const) {
  test(`a new password may not be the user name or a common one, ${language}`, async ({
    page,
    request,
  }) => {
    const user = newUser();
    try {
      await page.goto(`${loginUrl(base)}?language=${language}`);
      await fillRegistration(page, user.username, user.username);
      await expect(loginError(page)).toHaveText(
        themeMessage('invalidPasswordNotUsernameMessage', language),
      );
      await page.locator('#password').fill('PassWord123');
      await page.locator('#password-confirm').fill('PassWord123');
      await page.locator('[type=submit]').click();
      await expect(loginError(page)).toHaveText(
        themeMessage('invalidPasswordRegexPatternMessage', language),
      );
      await page.locator('#password').fill(user.password);
      await page.locator('#password-confirm').fill(user.password);
      await page.locator('[type=submit]').click();
      await page.waitForURL(`${base}/`);
    } finally {
      await deleteUsers(request, user.username);
    }
  });
}

/** How many connections Keycloak holds to PostgreSQL. Its pool keeps the ones that it opened. */
async function keycloakConnections(): Promise<number> {
  // The connection settings come from the PG* environment variables.
  const client = new Client({ connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    const { rows } = await client.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'keycloak'",
    );
    return rows[0].n;
  } finally {
    await client.end();
  }
}

// Keycloak shares PostgreSQL with the app: it must queue rather than take every connection.
test('a whole room registers at once', async ({ playwright, request }) => {
  // Every password is hashed, which takes a while on a small machine.
  test.setTimeout(60_000);
  const users = Array.from({ length: 120 }, newUser);
  try {
    const results = await Promise.allSettled(
      users.map(async (user) => {
        const browser = await playwright.request.newContext();
        try {
          await register(browser, base, user);
        } finally {
          await browser.dispose();
        }
      }),
    );
    const connections = await keycloakConnections();
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    // KC_DB_POOL_MAX_SIZE in compose.yaml. Without it, so many at once open far more.
    expect(connections).toBeLessThanOrEqual(20);
  } finally {
    await deleteUsers(request, ...users.map(({ username }) => username));
  }
});

// A shared computer: Keycloak may know someone although the app logged nobody in.
test('after a failed login the password is asked, and another name can be given', async ({
  context,
  page,
  request,
}) => {
  const [bob, carol] = [newUser(), newUser()];
  try {
    for (const user of [bob, carol]) {
      const elsewhere = await context.browser()!.newContext();
      await register(elsewhere.request, base, user);
      await elsewhere.close();
    }
    // Keycloak logs Bob in, but the app does not: the proof of this login is gone.
    await page.goto(loginUrl(base));
    await context.clearCookies({ name: /^sunquizzed-state-/ });
    await fillLogin(page, bob.username, bob.password);
    await page.waitForURL(`${base}/?login=failed`);
    expect(await account(page.request, base)).toBeNull();

    await page.goto(loginUrl(base));
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.locator('#kc-attempted-username')).toHaveValue(bob.username);
    await page.getByRole('button', { name: 'Log in with another name' }).click();
    await fillLogin(page, carol.username, carol.password);
    await page.waitForURL(`${base}/`);
    expect(await account(page.request, base)).toEqual({ username: carol.username });

    // A login that succeeded ends it: Keycloak knows the browser and asks nothing.
    await logIn(page, base, async () => {});
    expect(await account(page.request, base)).toEqual({ username: carol.username });
  } finally {
    await deleteUsers(request, bob.username, carol.username);
  }
});

test("Keycloak's pages are in the language of the app", async ({ page }) => {
  for (const language of ['sv', 'en']) {
    await page.goto(`${loginUrl(base)}?language=${language}`);

    await expect(page.locator('html')).toHaveAttribute('lang', language);
  }
});

// The language that a user registered in is stored with the user in Keycloak.
for (const [registered, chosen] of [
  ['en', 'sv'],
  ['sv', 'en'],
] as const) {
  test(`registered in ${registered}, known pages follow the app in ${chosen}`, async ({
    context,
    page,
    request,
  }) => {
    const user = newUser();
    try {
      await page.goto(`${loginUrl(base)}?language=${registered}`);
      await fillRegistration(page, user.username, user.password);
      await page.waitForURL(`${base}/`);

      // The page that knows the name.
      await context.addCookies([{ name: 'sunquizzed-ask', value: '1', url: `${base}/api/` }]);
      await page.goto(`${loginUrl(base)}?language=${chosen}`);
      await expect(page.locator('#kc-attempted-username')).toHaveValue(user.username);
      await expect(page.locator('html')).toHaveAttribute('lang', chosen);
      await expect(page.getByText(themeMessage('reauthenticate', chosen))).toBeVisible();

      await demandNewPassword(request, user.username);
      await page.locator('#password').fill(user.password);
      await page.locator('#kc-login').click();
      await expect(page.locator('#password-new')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', chosen);
      await expect(page.getByText(themeMessage('updatePasswordMessage', chosen))).toBeVisible();
    } finally {
      await deleteUsers(request, user.username);
    }
  });
}
