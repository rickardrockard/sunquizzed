// The steps of keycloak-test.sh and hosting-test.sh around a backup: the same user and quiz before
// it, and after it has been restored.
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { fillLogin, logIn } from '../login';
import { png, upload } from '../media';
import { choice } from '../questions';
import { expectJoined } from '../joined';
import { answer } from '../answer';

const base = new URL(process.env.BASE_URL!).origin;
const username = process.env.TEST_USER!;
// hosting-test.sh backs up a user whose password was never reset.
const password = process.env.TEST_PASSWORD ?? 'E2e-second-password';
const title = 'E2E backup';

async function changes(page: Page) {
  const cookies = await page.context().cookies(base);
  return { 'X-XSRF-TOKEN': cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value };
}

test('a quiz with a picture is made @before-backup', async ({ page }) => {
  await logIn(page, base, () => fillLogin(page, username, password));
  const uploaded = await upload(page.request, base, png(800, 500));
  expect(uploaded.status()).toBe(201);
  const { file } = await uploaded.json();
  const headers = await changes(page);
  const created = await page.request.post('/api/quizzes', { headers, data: { title } });
  const { id } = await created.json();
  const added = await page.request.post(`/api/quizzes/${id}/questions?version=1`, {
    headers,
    data: {
      id: randomUUID(),
      timeLimitSeconds: 60,
      readingTimeSeconds: 0,
      maxPoints: 1000,
      design: choice('What is in the picture?', ['Oslo', 'Lund'], ['a'], { files: [file] }),
    },
  });
  expect(added.status(), await added.text()).toBe(201);
});

test('after the restore the user logs in and plays it @restored', async ({ browser, page }) => {
  await logIn(page, base, () => fillLogin(page, username, password));
  const { quizzes } = await (await page.request.get('/api/quizzes')).json();
  const { id } = quizzes.find((quiz: { title: string }) => quiz.title === title);
  const game = await page.request.post('/api/games', {
    headers: await changes(page),
    data: { quizId: id },
  });
  const { pin, token } = await game.json();
  const advance = async (state: string, questionNumber: number) => {
    const response = await page.request.post(`/api/games/${pin}/advance`, {
      headers: { ...(await changes(page)), 'Game-Token': token },
      data: { state, questionNumber },
    });
    expect(response.status(), await response.text()).toBe(204);
  };
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [`sunquizzed.token.host.${pin}`, token],
  );
  await page.goto(`/host/${pin}`);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(`/play/${pin}`);
  await phone.locator('#nickname').fill('Bo');
  await phone.getByRole('button', { name: 'Join' }).click();
  await expectJoined(phone, 'Bo');

  await advance('LOBBY', 0);
  for (const shown of [page, phone]) {
    const picture = shown.getByRole('img', { name: 'Picture for the question' });
    await expect(picture).toHaveJSProperty('naturalWidth', 800);
  }
  // What has just appeared takes no press for a moment.
  await expect(phone.getByRole('button', { name: 'Oslo' })).toBeVisible();
  await phone.waitForTimeout(500);
  // The only player's answer closes the question.
  const arrived = phone.waitForResponse((response) => response.url().endsWith('/answers'));
  await answer(phone, 'Oslo');
  expect((await arrived).status()).toBe(204);
  await advance('QUESTION_CLOSED', 1);
  await expect(page.getByText('Bo', { exact: true })).toBeVisible();
});
