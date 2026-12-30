import { expect, test } from '@playwright/test';

test('the app’s pages say what they may load, and no other site may show them', async ({
  page,
}) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) {
      violations.push(message.text());
    }
  });
  // The start page, and a path that only the app knows.
  for (const path of ['/', '/play']) {
    const headers = (await page.goto(path))!.headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('same-origin');
    await expect(page.locator('h1')).toBeVisible();
  }
  expect(violations).toEqual([]);
});

test('a line break at the end of the login page’s path does not reach Keycloak', async ({
  request,
}) => {
  const response = await request.get('/auth/realms/sunquizzed/protocol/openid-connect/auth%0A');
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain('<center>nginx</center>');
});

test('a ";" under /auth does not reach Keycloak, also after a line break', async ({ request }) => {
  const actions = '/auth/realms/sunquizzed/login-actions';
  for (const path of [`${actions}/x;y`, `${actions}/x%0A;y`]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    // nginx's own page, not an answer of Keycloak.
    expect(await response.text(), path).toContain('<center>nginx</center>');
  }
});
