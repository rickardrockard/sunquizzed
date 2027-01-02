import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { join } from '../live-game';
import { test } from '../host';
import { send } from '../answer';

// A host makes a question in the studio, saves it, opens it again and plays it.

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Studio ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = { id: (await created.json()).id, title };
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUxAAAAABJRU5ErkJggg==',
  'base64',
);

/** An answer on the preview's phone, or on a player's. */
const option = (within: Page, name: RegExp) =>
  within.locator('app-design-view').getByRole('button', { name });

test('a question is made, saved, opened again and played', async ({ browser, page, request }) => {
  await page.goto(`/quizzes/${quiz.id}`);
  const sentence = page.getByRole('textbox', {
    name: 'Write your question or a text',
  });

  await test.step('from "True or false", with a picture', async () => {
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByRole('button', { name: /True or false A question/ }).click();
    await sentence.fill('Is this a dot?');
    await page.getByRole('button', { name: 'Choose a picture' }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'From your device…' }).click();
    await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
    await expect(page.getByRole('img', { name: 'Change picture' })).toBeVisible();
    await page.getByRole('button', { name: 'Right: answer A' }).click();
    await page.getByRole('button', { name: 'Save question' }).click();
    await expect(page.getByRole('dialog')).toContainText('The question is saved in your quiz');
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
  });

  await test.step('opened again and changed', async () => {
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await expect(sentence).toHaveValue('Is this a dot?');
    await sentence.fill('Is this one dot?');
    await page.getByRole('button', { name: 'Save question' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
    await expect(page.getByRole('heading', { name: 'Is this one dot?' })).toBeVisible();
  });

  await test.step('played', async () => {
    await page.getByRole('button', { name: 'Start game', exact: true }).click();
    await expect(page).toHaveURL(/\/host\/\d{6}$/);
    const pin = new URL(page.url()).pathname.split('/').pop()!;
    const phone = await (
      await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage();
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill('Anna');
    await phone.getByRole('button', { name: 'Join', exact: true }).click();
    // A second player, so that the question stays open after the first has answered.
    await join(request, pin, 'Bo');
    await page.getByRole('button', { name: 'Start the game' }).click();
    await expect(phone.getByText('Is this one dot?')).toBeVisible();
    const yes = option(phone, /True/);
    // A question with a picture is read before it can be answered.
    await expect(yes).toBeVisible({ timeout: 10_000 });
    // What has just appeared takes no press for a moment.
    await phone.waitForTimeout(500);
    await yes.click();
    await send(phone);
    await expect(phone.getByText('Your answer has arrived.')).toBeVisible();
    await phone.context().close();
  });
});

test('a question type is deleted while a question made from it is open', async ({
  page,
  request,
}) => {
  // A layout that no other test makes, so that the type is this host's own.
  const block = (id: string) => ({ id, block: 'text', text: `Choice ${id}` });
  const answers = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const name = `E2E Seven ${randomUUID().slice(0, 8)}`;
  const made = await request.post('/api/question-types', {
    data: {
      name,
      design: {
        rows: [
          [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: '' }] }],
          [{ id: 'a2', blocks: answers.map(block) }],
        ],
        asks: [{ id: 'k1', do: 'click', blocks: answers, pick: 'many' }],
      },
    },
  });
  expect(made.status()).toBe(201);
  const other = await page.context().newPage();

  await page.goto(`/quizzes/${quiz.id}/studio/new`);
  await page.getByRole('button', { name, exact: false }).first().click();
  await page
    .getByRole('textbox', { name: 'Write your question or a text' })
    .fill('Which of seven?');
  await page.getByRole('button', { name: 'Right: answer A' }).click();

  await test.step('deleted in another tab, after asking', async () => {
    await other.goto(`/quizzes/${quiz.id}/studio/new`);
    await other.getByRole('button', { name: `Delete ${name}` }).click();
    await expect(other.getByRole('dialog')).toContainText(
      'Questions made from it stay as they are.',
    );
    // By keyboard: a tap this soon after the question appeared is not taken.
    await other.getByRole('button', { name: 'Yes, delete' }).press('Enter');
    await expect(other.getByRole('button', { name: `Delete ${name}` })).toHaveCount(0);
    await expect(other.getByRole('status').filter({ hasText: 'is deleted' })).toHaveCount(1);
  });

  await test.step('the question is saved, and the type stays deleted', async () => {
    await page.getByRole('button', { name: 'Save question' }).click();
    await expect(page.getByRole('dialog')).toContainText('The question is saved in your quiz');
    const { questionTypes } = await (await request.get('/api/question-types')).json();
    expect(questionTypes.map((type: { name: string }) => type.name)).not.toContain(name);
  });
});
