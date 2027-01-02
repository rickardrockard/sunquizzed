// A game with info pages comes back after the backend is killed during a question: on the page
// before it. keycloak-test.sh runs it: the test asks for the restart by a file in /state, and the
// script removes the file when the backend is back.
import { existsSync, writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';
import { pagedQuiz, pick, press, shown } from '../paged-quiz';

const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test('a game with pages goes on after the backend was killed @pages-restart', async ({
  page: host,
  request,
  browser,
}) => {
  test.setTimeout(180_000);
  const quiz = await pagedQuiz(request, ['First?', { page: 'Part 2' }, 'Second?']);
  await host.goto(`/quizzes/${quiz.id}`);
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop();
  const join = async (nickname: string) => {
    const phone = await (await browser.newContext()).newPage();
    await phone.goto(`/play/${pin}`);
    await phone.locator('#nickname').fill(nickname);
    await phone.locator('button[type=submit]').click();
    await expectJoined(phone, nickname);
    return phone;
  };
  // Bo never answers the second question, which so stays open.
  const phone = await join('Anna');
  const bo = await join('Bo');
  await press(host, 'Start the game');
  await pick(phone, 'True');
  await pick(bo, 'False');
  await press(host, 'Show the leaderboard');
  await press(host, 'Next');
  await press(host, 'Next');
  // Anna has answered the second question when the backend is killed.
  await pick(phone, 'True');
  await expect(phone.getByText('Your answer has arrived.')).toBeVisible();

  writeFileSync('/state/restart', '');
  await expect.poll(() => existsSync('/state/restart'), { timeout: 120_000 }).toBe(false);

  for (const page of [host, phone]) {
    await expect(heading(page)).toHaveText('Info page', { timeout: 60_000 });
    await expect(shown(page)).toHaveText('Part 2');
  }
  await press(host, 'Next');
  // Asked again, and the answer from before is gone.
  await pick(phone, 'True');
  await pick(bo, 'False');
  await press(host, 'Show the final result');
  await expect(heading(host)).toHaveText('Congratulations, Anna!');
});
