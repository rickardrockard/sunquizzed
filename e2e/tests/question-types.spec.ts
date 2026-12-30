import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';
import { addOldQuestion } from '../studio';

// A host makes a question type while writing a question, and uses it.

let title: string;
let typeName: string;

test.beforeEach(() => {
  const run = randomUUID();
  title = `E2E Typer ${run}`;
  typeName = `E2E Ja eller nej ${run.slice(0, 8)}`;
});

/** The quiz is removed. A type cannot be, so it is hidden: it goes to nobody with the host. */
test.afterEach(async ({ request }) => {
  const { quizzes } = await (await request.get('/api/quizzes')).json();
  const quiz = quizzes.find((other: { title: string }) => other.title === title);
  if (quiz) {
    await request.delete(`/api/quizzes/${quiz.id}?version=${quiz.version}`);
  }
  const { questionTypes } = await (await request.get('/api/question-types')).json();
  const made = questionTypes.find((type: { name: string }) => type.name === typeName);
  if (made) {
    await request.patch(`/api/question-types/${made.id}`, {
      data: { hidden: true },
    });
  }
});

test('a host makes a question type and uses it in a question', async ({ page }) => {
  await page.goto('/quizzes');
  await page.getByLabel('Title of a new quiz').fill(title);
  await page.getByRole('button', { name: 'Create quiz' }).click();
  await page.getByRole('link', { name: title, exact: true }).click();

  await addOldQuestion(page, 'Free text');
  await page.getByLabel('Question', { exact: true }).fill('Flyter is?');

  await page.getByRole('button', { name: 'New question type' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(typeName);
  // Two files and a written answer: no built-in type has that.
  await dialog.getByLabel('2', { exact: true }).check();
  await dialog.getByLabel('They write the answer').check();
  await dialog.getByRole('button', { name: 'Create type' }).click();

  await expect(dialog).toBeHidden();
  // An earlier run's equal type is chosen instead, under its own name.
  const chosen = (await page.getByLabel('Question type').locator('option:checked').textContent())!
    .trim()
    .replace(/ \(hidden\)$/, '');
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Flyter is?');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUxAAAAABJRU5ErkJggg==',
    'base64',
  );
  for (const file of ['#question-2-file-input', '#question-3-file-input']) {
    await page.locator(file).setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
  }
  await expect(page.getByRole('img', { name: 'The question’s picture' })).toHaveCount(2);
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'The question is saved.' }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Flyter is?' })).toBeVisible();
  await expect(page.getByText(chosen)).toBeVisible();

  // Hidden on the page of types, it stays with the question that has it.
  if (chosen === typeName) {
    await page.goto('/question-types');
    await page.getByRole('button', { name: `Hide ${typeName}` }).click();
    await expect(page.getByRole('button', { name: `Show ${typeName} again` })).toBeVisible();
  }
});
