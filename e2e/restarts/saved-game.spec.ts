// A game goes on after the backend is killed (ADR 0021). keycloak-test.sh runs it: the test asks
// for the restart by a file in /state, and the script removes the file when the backend is back.
import { randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { choice } from '../questions';
import { expectJoined } from '../joined';
import { send } from '../answer';

async function killBackend() {
  writeFileSync('/state/restart', '');
  await expect.poll(() => existsSync('/state/restart'), { timeout: 120_000 }).toBe(false);
}

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
/** The words of a question. */
const asked = (page: Page) => page.locator('.d-words').first();
/** Options that have just appeared take no press: a moment, as a player needs to read them. */
async function answer(page: Page, option: 'True' | 'False') {
  await expect(page.getByRole('button', { name: option })).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: option }).click();
  await send(page);
}

test('a game goes on after the backend was killed @saved-game', async ({
  page: host,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  // Named as the tests name theirs: the clean-up of the host removes it without a session.
  const title = `E2E Restart ${randomUUID()}`;
  const { id } = await (await request.post('/api/quizzes', { data: { title } })).json();
  for (const version of [1, 2]) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        // The same points however fast.
        timing: 'limit',
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        design: choice(`Question ${version}`, ['True', 'False']),
      },
    });
    expect(added.status()).toBe(201);
  }

  await host.goto('/quizzes');
  await host.getByRole('button', { name: `Start game: “${title}”` }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  const phones: Page[] = [];
  for (const nickname of ['Anna', 'Bo']) {
    const phone = await (await browser.newContext()).newPage();
    await phone.goto(`/play/${pin}`);
    await phone.locator('#nickname').fill(nickname);
    await phone.locator('button[type=submit]').click();
    await expectJoined(phone, nickname);
    phones.push(phone);
  }
  const [anna, bo] = phones;
  await host.getByRole('button', { name: 'Start the game' }).click();
  await answer(anna, 'True');
  await answer(bo, 'False');
  await host.getByRole('button', { name: 'Show the leaderboard' }).click();
  await host.waitForTimeout(700);
  await host.getByRole('button', { name: 'Next question' }).click();
  // Anna has answered the second question when the backend is killed, and Bo has not.
  await answer(anna, 'True');
  await expect(anna.getByText('Your answer has arrived.')).toBeVisible();

  await killBackend();

  await expect(heading(host)).toHaveText('Leaderboard', { timeout: 60_000 });
  await host.waitForTimeout(700);
  await host.getByRole('button', { name: 'Next question' }).click();
  for (const phone of phones) {
    await answer(phone, 'True');
  }
  await host.getByRole('button', { name: 'Show the final result' }).click();
  await expect(heading(host)).toHaveText('Congratulations, Anna!');
  // The podium: names and points.
  const rows = host.getByRole('listitem');
  await expect(rows.locator('.verbatim')).toHaveText(['Anna', 'Bo']);
  await expect(rows.locator('.soft')).toHaveText([/^\s*2,000 points\s*$/, /^\s*1,000 points\s*$/]);
});
