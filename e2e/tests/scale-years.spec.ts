import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';

// "When did Cleopatra die?", made in the studio on a scale from 5000 BC to 500 AD and played on a
// phone.

let quiz: string;
let typeName: string;

test.beforeEach(async ({ request }) => {
  typeName = `E2E Years ${randomUUID().slice(0, 8)}`;
  const created = await request.post('/api/quizzes', {
    data: { title: `E2E Years ${randomUUID()}` },
  });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
});

test.afterEach(async ({ request }) => {
  // The layout is shared as it is saved: removed again, so that the next run shares it too.
  const { questionTypes } = await (await request.get('/api/question-types')).json();
  for (const type of questionTypes.filter(({ name }: { name: string }) => name === typeName)) {
    expect((await request.delete(`/api/question-types/${type.id}`)).status()).toBe(204);
  }
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz}?version=${version}`)).status()).toBe(204);
});

const shot = async (on: Page, name: string) => {
  if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/years-${name}.png` });
};

test('a year before Christ is asked for and shown', async ({ browser, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(`/quizzes/${quiz}`);
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: /Empty question/ }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: /Text/ }).first().click();
  await page.getByRole('textbox', { name: 'Write your question or a text' }).fill('When did Cleopatra die?');
  await page.getByRole('button', { name: 'New area below' }).click();
  await page.getByRole('region', { name: 'Area 2' }).getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Scale/ }).click();

  await page.getByRole('button', { name: 'years', exact: true }).click();
  await page.getByRole('textbox', { name: 'From', exact: true }).fill('5000');
  await page.getByRole('combobox', { name: 'Before or after Christ: From' }).selectOption('bc');
  await page.getByRole('textbox', { name: 'To', exact: true }).fill('500');
  const where = 'Where thing 1 belongs, area 2';
  await page.getByRole('textbox', { name: where }).fill('30');
  await page.getByRole('combobox', { name: `Before or after Christ: ${where}` }).selectOption('bc');
  await expect(page.getByPlaceholder('Your answer')).toBeVisible();
  await shot(page, 'studio-1366');
  await page.setViewportSize({ width: 360, height: 640 });
  // The year of the thing has room for its digits also on a phone.
  const year = page.getByRole('textbox', { name: where });
  await year.scrollIntoViewIfNeeded();
  expect((await year.boundingBox())!.width).toBeGreaterThan(60);
  await shot(page, 'studio-360');
  await page.setViewportSize({ width: 1366, height: 768 });
  // Left on, as it is; only the name is the test's own.
  await expect(page.getByRole('switch', { name: 'Share as a question type' })).toBeChecked();
  await page.getByRole('textbox', { name: 'Name of the question type' }).fill(typeName);
  await page.getByRole('button', { name: 'Save question' }).first().click();
  const saved = page.getByRole('dialog');
  await expect(saved).toContainText('The question is saved in your quiz');
  await expect(saved).toContainText(`“${typeName}” is created.`);
  await expect(saved).not.toContainText('Only the question type was not');
  await expect(page).toHaveURL(/\/studio\/(?!new)[-0-9a-f]+$/);
  await page.goto(`/quizzes/${quiz}`);
  await expect(page.locator('app-question-summary li')).toContainText('Your answer: 30 BC');

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await expect(page).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(page.url()).pathname.split('/').pop()!;
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    locale: 'en-US',
  });
  const phone = await context.newPage();
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(phone.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
  await page.getByRole('button', { name: 'Start the game' }).click();

  const held = phone.locator('app-scale-line .held .thing');
  await expect(held).toHaveText('Your answer');
  // Options that have just appeared take no press, and look no different (GLANCE in
  // frontend/src/app/game/settle.ts). A press on plus or minus then would also make the next one,
  // on the send button, be taken for drumming: wait as long as a player needs to look.
  await phone.waitForTimeout(500);
  // The keyboard goes to the start of the line, and plus takes a year at a time.
  await held.press('Home');
  const value = phone.locator('app-scale-line .fine strong');
  await expect(value).toHaveText('5000 BC');
  await phone.locator('app-scale-line .placed').press('End');
  await expect(value).toHaveText('500 AD');
  await phone.getByRole('button', { name: 'Lower' }).tap();
  await expect(value).toHaveText('499 AD');
  await expect(phone.locator('app-scale-line .value').first()).toHaveText('5000 BC');
  await shot(phone, 'open-360');
  await shot(page, 'open-board');
  // Here and not at the result: a press that is not taken says nothing.
  const answered = phone.waitForResponse((response) => response.url().endsWith('/answers'), {
    timeout: 5000,
  });
  await phone.locator('.bar .button.big').tap();
  expect((await answered).ok()).toBe(true);

  await expect(page.locator('app-scale-board .row .is')).toHaveText('30 BC', { timeout: 40_000 });
  await expect(phone.locator('app-scale-line .detail')).toContainText('Right: 30 BC');
  await expect(phone.locator('app-scale-line .detail')).toContainText('You: 499 AD');
  await shot(phone, 'closed-360');
  await shot(page, 'closed-board');
  await context.close();
});
