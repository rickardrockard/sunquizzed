// The whole way from asking for an invite to an account (ADR 0025), through the pages, as the app
// is online. It chooses the mode as the administrator of proxy-test.sh, and opens registration
// again, as the other tests register users.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { account, deleteUsers, fillLogin, loginUrl, newUser } from '../login';

// Only with TRUSTED_PROXY: without it Keycloak takes the pages to be http, and a login fails.
const trusted = process.env.PROXY_TEST_TRUSTED === 'true';
const proxied = 'https://first-door:8443';

async function choose(admin: Page, mode: 'open' | 'approval' | 'closed') {
  const radio = admin.locator(`input[value=${mode}]`);
  // Checked at first is the mode that applies.
  if (!(await radio.isChecked())) {
    await radio.check();
    await admin.getByRole('button', { name: 'Save' }).click();
    await expect(admin.getByText(/^Saved\./)).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Save' })).toBeDisabled();
  }
}

async function register(page: Page, user: ReturnType<typeof newUser>) {
  await page.locator('#username').fill(user.username);
  await page.locator('#password').fill(user.password);
  await page.locator('#password-confirm').fill(user.password);
  await page.locator('[type=submit]').click();
}

test('a requested and approved invite makes one account, and only an invite gets past', async ({
  browser,
  page: admin,
  request,
}) => {
  test.skip(!trusted, 'a login behind an HTTPS proxy needs TRUSTED_PROXY');
  const user = newUser();
  const other = newUser();
  const email = `e2e-${randomUUID()}@example.com`;
  const newBrowser = async () => (await browser.newContext()).newPage();

  await admin.goto(`${proxied}/admin`);
  await admin.getByLabel('User name').fill(process.env.ADMIN_USERNAME!);
  await admin.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await admin.getByRole('button', { name: 'Log in' }).click();
  try {
    await choose(admin, 'approval');

    const guest = await newBrowser();
    await guest.goto(`${proxied}/`);
    await guest.getByRole('link', { name: 'Request an invite' }).click();
    await guest.getByLabel('Email address').fill(email);
    await guest.getByRole('button', { name: 'Send request' }).click();
    await expect(guest.getByRole('heading', { name: 'Request received' })).toBeVisible();

    await admin.getByRole('button', { name: 'Refresh the lists' }).click();
    await admin.getByRole('button', { name: `Approve ${email}` }).click();
    const link = (await admin.locator('dialog .link').textContent())!.trim();
    expect(link).toMatch(new RegExp(`^${proxied}/invite#.{43}$`));
    // A tap on "Done" is not taken at once; a key is.
    await admin.getByRole('button', { name: 'Done' }).press('Enter');
    await expect(admin.locator('dialog')).toHaveCount(0);

    await guest.goto(link);
    await guest.getByRole('link', { name: 'Register', exact: true }).click();
    await register(guest, user);
    await guest.waitForURL(`${proxied}/`);
    expect(await account(guest.request, proxied)).toEqual({ username: user.username });

    const second = await newBrowser();
    await second.goto(link);
    await expect(second.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
    await second.goto(loginUrl(proxied));
    await fillLogin(second, user.username, user.password);
    await second.waitForURL(`${proxied}/`);
    expect(await account(second.request, proxied)).toEqual({ username: user.username });

    await choose(admin, 'closed');
    const stranger = await newBrowser();
    await stranger.goto(`${loginUrl(proxied)}?register=true`);
    await expect(stranger).toHaveURL(`${proxied}/?login=closed`);

    // With a link also now.
    await admin.getByRole('button', { name: 'Make invite' }).click();
    const own = (await admin.locator('dialog .link').textContent())!.trim();
    await stranger.goto(own);
    await stranger.getByRole('link', { name: 'Register', exact: true }).click();
    await register(stranger, other);
    await stranger.waitForURL(`${proxied}/`);
    expect(await account(stranger.request, proxied)).toEqual({ username: other.username });
  } finally {
    await admin.goto(`${proxied}/admin`);
    await choose(admin, 'open');
    await deleteUsers(request, user.username, other.username);
  }
});
