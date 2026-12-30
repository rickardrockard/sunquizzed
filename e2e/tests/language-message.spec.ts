import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

/** The message about a language that could not be fetched, on a screen where a game is played. */

async function box(locator: Locator) {
  return (await locator.boundingBox())!;
}

/** A long question with six options, so that the language button is out of sight. */
async function createQuiz(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Language ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  const options = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, text: `Answer ${id}` }));
  const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      typeId: '0d7835a3-52f2-4291-9a76-09498e903d3f',
      timeLimitSeconds: 60,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      content: [{ text: 'E2E? '.repeat(30) }],
      input: { options },
      scoring: { correct: ['a', 'b'] },
    },
  });
  expect(added.status()).toBe(201);
  return id;
}

let quizId: string;

test.beforeEach(async ({ request }) => {
  quizId = await createQuiz(request);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quizId}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quizId}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

/** Fails to change the language, leaves the button out of sight, and closes the message. */
async function keepsOff(page: Page, scrollerName: string, pressed: Locator) {
  const language = page.getByRole('button', { name: 'Language' });
  await language.click();
  await page.getByRole('button', { name: 'Svenska' }).click();
  const message = page.getByRole('alert').filter({ hasText: 'could not be loaded' });
  await expect(message).toBeVisible();
  const scroller = page.locator(scrollerName);
  await scroller.evaluate((element) => element.scrollTo({ top: 0 }));
  await expect(language).not.toBeInViewport();
  await expect(pressed).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () => {
      const [over, button] = [await box(message), await box(pressed)];
      return over.y + over.height <= button.y && over.y >= 0;
    })
    .toBe(true);

  await message.getByRole('button', { name: 'Close' }).click();
  await expect(message).toBeHidden();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(0);
}

for (const [width, height] of [
  [320, 568],
  [568, 320],
]) {
  test(`keeps off the buttons that play the game, ${width} by ${height}`, async ({
    browser,
    request,
  }) => {
    const created = await request.post('/api/games', { data: { quizId } });
    expect(created.status()).toBe(201);
    const { pin, token } = await created.json();
    const open = async () => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
      const page = await context.newPage();
      await page.route('**/i18n/sv.json', (route) => route.abort());
      return { context, page };
    };

    const phone = await open();
    await phone.page.goto(`/play/${pin}`);
    await phone.page.getByLabel('Nickname').fill('Anna');
    await phone.page.getByRole('button', { name: 'Join' }).click();
    await expect(phone.page.getByRole('heading', { level: 1 })).toHaveText('You’re in!');
    const data = { state: 'LOBBY', questionNumber: 0 };
    const headers = { 'Game-Token': token };
    await request.post(`/api/games/${pin}/advance`, { data, headers });

    await test.step('the button that sends the answer', async () => {
      await keepsOff(phone.page, '.scroll', phone.page.getByRole('button', { name: /^Send/ }));
    });

    await test.step('the host’s button', async () => {
      const host = await open();
      await host.page.addInitScript(
        ([key, value]) => localStorage.setItem(key, value),
        [`sunquizzed.token.host.${pin}`, token],
      );
      await host.page.goto(`/host/${pin}`);
      await keepsOff(
        host.page,
        'main',
        host.page.getByRole('button', { name: 'End question now' }),
      );
      await host.context.close();
    });
    await phone.context.close();
  });
}
