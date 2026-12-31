import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';

// nginx does not pass on the upgrade, so no live connection gets through: the pages say so.

const blocked = 'The live connection does not get through.';
const guide = (page: Page) => page.getByRole('link', { name: 'Read the guide' });

test('a host, a player and "Try" are told that the live connection is stopped', async ({
  browser,
  page,
  request,
}) => {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Proxy ${randomUUID()}` },
  });
  const { id } = await created.json();
  const question = await request.post(`/api/quizzes/${id}/questions?version=1`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 20,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: {
        rows: [
          [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Yes?' }] }],
          [
            {
              id: 'a2',
              blocks: [
                { id: 'a', block: 'text', text: 'Yes' },
                { id: 'b', block: 'text', text: 'No' },
              ],
            },
          ],
        ],
        asks: [{ id: 'k1', do: 'click', blocks: ['a', 'b'], pick: 'one', right: ['a'] }],
      },
    },
  });
  expect(question.status()).toBe(201);

  await test.step('the host', async () => {
    await page.goto(`/quizzes/${id}`);
    await page.getByRole('button', { name: 'Start game', exact: true }).click();
    await expect(page).toHaveURL(/\/host\/\d{6}$/);
    await expect(page.getByText(blocked)).toBeVisible({ timeout: 20_000 });
    await expect(guide(page)).toHaveAttribute('href', /going-online\.md#8-the-reverse-proxy$/);
  });

  await test.step('a player, who joins by an ordinary request', async () => {
    const pin = new URL(page.url()).pathname.split('/').pop()!;
    const phone = await (await browser.newContext()).newPage();
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill('Anna');
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByText(`${blocked} Ask the host.`)).toBeVisible({ timeout: 20_000 });
    await expect(guide(phone)).toHaveCount(0);
  });

  await test.step('"Try"', async () => {
    await page.goto(`/quizzes/${id}/try`);
    await expect(page.getByText(blocked)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('iframe')).toHaveCount(0);
  });
});

test('the administrator tests the connection', async ({ page }) => {
  await page.goto('/admin');
  await page.getByLabel('User name').fill(process.env.ADMIN_USERNAME!);
  await page.getByLabel('Password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('button', { name: 'Test the connection' }).click();
  await expect(page.getByRole('status').filter({ hasText: blocked })).toBeVisible();
});
