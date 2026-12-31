import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { Client } from 'pg';
import { test } from '../host';

// A host fetches the sound of a link, through the stand-in for MeTube in e2e/compose.suite.yaml.
// Nothing reaches YouTube.

test.skip(!process.env.METUBE_STANDIN, 'needs the stand-in: see README.md in this folder');

/** The administrator's switch, set in the database: the stack need not have an administrator. */
async function allowLinks(on: boolean) {
  const client = new Client({ connectionTimeoutMillis: 5_000 });
  await client.connect();
  try {
    await client.query('UPDATE metube SET enabled = $1', [on]);
  } finally {
    await client.end();
  }
}

test.beforeAll(() => allowLinks(true));
test.afterAll(() => allowLinks(false));

test('a link that is too long is fetched in a piece, into the question', async ({
  page,
  request,
}) => {
  const title = `E2E Links ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const quiz = (await created.json()).id;
  try {
    await page.goto(`/quizzes/${quiz}`);
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByRole('button', { name: /Listen and answer/ }).click();
    await page
      .getByRole('textbox', { name: 'Link to a video on YouTube' })
      .fill('https://youtu.be/long0000001');
    const go = page.getByRole('button', { name: 'Fetch from the link' });
    await go.click();
    await expect(page.getByText(/The video is too long/)).toBeVisible();
    await page.getByLabel('From', { exact: true }).fill('1:00');
    await page.getByLabel('To', { exact: true }).fill('1:20');
    await go.click();
    // The fetched sound is the block's file by itself.
    await expect(page.getByRole('button', { name: 'Add a part' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('0:00 of 0:20')).toBeVisible();
  } finally {
    const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
    expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
  }
});
