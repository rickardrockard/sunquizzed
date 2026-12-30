import { expect, test } from '@playwright/test';
import { Client } from 'pg';

/** What the database holds now, so that the test does not repeat the seed data. */
async function storedMessage(): Promise<string> {
  // The connection settings come from the PG* environment variables.
  const client = new Client({ connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT message FROM app_info');
    expect(rows, 'rows in app_info').toHaveLength(1);
    return rows[0].message;
  } finally {
    await client.end();
  }
}

// The page no longer prints the message. What it is given is still what the database holds, and it
// says nothing about a server or database that cannot be reached.
test('the start page is served what the database holds, without an error', async ({ page }) => {
  const message = await storedMessage();
  const answered = page.waitForResponse('**/api/info');

  await page.goto('/');

  expect(await (await answered).json()).toMatchObject({ message });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Who knows the most?');
  await expect(page.getByRole('status')).toHaveText('');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('a language that cannot be fetched is told without moving the page', async ({ page }) => {
  await page.route('**/i18n/sv.json', (route) => route.abort());
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  const join = page.getByRole('button', { name: 'Join' });
  const before = await join.boundingBox();

  const language = page.getByRole('button', { name: 'Language' });
  await language.click();
  await page.getByRole('button', { name: 'Svenska' }).click();
  await expect(page.getByRole('alert')).toContainText('The language could not be loaded.');

  expect(await join.boundingBox()).toEqual(before);
  const button = (await language.boundingBox())!;
  const message = (await page.getByRole('alert').boundingBox())!;
  expect(message.y).toBeGreaterThanOrEqual(button.y + button.height);

  await page.getByRole('button', { name: 'Close' }).press('Enter');
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(language).toBeFocused();
});

test('the language menu opens inside the window, moves nothing and closes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  const language = page.getByRole('button', { name: 'Language' });
  const english = page.getByRole('button', { name: 'English' });
  const join = page.getByRole('button', { name: 'Join' });
  const before = await join.boundingBox();

  await language.press('Enter');
  await expect(english).toBeInViewport({ ratio: 1 });
  await expect(english).toHaveAttribute('aria-current', 'true');
  expect(await join.boundingBox()).toEqual(before);

  await page.keyboard.press('Escape');
  await expect(english).toBeHidden();
  await expect(language).toBeFocused();

  await language.click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(english).toBeHidden();

  await language.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Språk' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Svenska' })).toBeHidden();
});

test('the page names the app’s icons, and both are served as pictures', async ({ page }) => {
  await page.goto('/');

  const icons = page.locator('link[rel="icon"]');
  await expect(icons).toHaveCount(2);
  for (const [href, type] of [['favicon.ico', 'image/x-icon'], ['favicon.svg', 'image/svg+xml']]) {
    await expect(page.locator(`link[rel="icon"][href="${href}"]`)).toHaveCount(1);
    // A file that is not there would be answered with the app's page.
    expect((await page.request.get(`/${href}`)).headers()['content-type']).toBe(type);
  }
});

// The disc left of the question mark, as it is drawn: the logo does not take the text's colour.
test('the logo beside the name has its own colours, also on the login page', async ({ page }) => {
  const discColour = async (png: Buffer) =>
    page.evaluate(async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      context.drawImage(image, 0, 0);
      const x = Math.round(image.width * 0.29);
      return [...context.getImageData(x, image.height / 2, 1, 1).data.slice(0, 3)];
    }, png.toString('base64'));
  const yellow = [0xf2, 0xc4, 0x43];

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });

    await page.goto('/');
    const mark = page.locator('.wordmark .icon');
    await expect(mark).toBeVisible();
    expect(await discColour(await mark.screenshot()), colorScheme).toEqual(yellow);

    await page.goto('/api/login/keycloak');
    const link = page.locator('#kc-header-wrapper a');
    const box = (await link.boundingBox())!;
    // The mark is the first 28 px of the link, in the middle of its height.
    const clip = { x: box.x, y: box.y + (box.height - 28) / 2, width: 28, height: 28 };
    expect(await discColour(await page.screenshot({ clip })), colorScheme).toEqual(yellow);
  }
});
