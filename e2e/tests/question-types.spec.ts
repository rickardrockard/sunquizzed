import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';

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
    await request.patch(`/api/question-types/${made.id}`, { data: { hidden: true } });
  }
});

test('a host makes a question type and uses it in a question', async ({ page }) => {
  await page.goto('/quizzes');
  await page.getByLabel('Title of a new quiz').fill(title);
  await page.getByRole('button', { name: 'Create quiz' }).click();
  await page.getByRole('link', { name: title, exact: true }).click();

  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByLabel('Question', { exact: true }).fill('Flyter is?');

  await page.getByRole('button', { name: 'New question type' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(typeName);
  await dialog.getByLabel('The same in every question').check();
  // Options of this run alone, so that no equal type exists from an earlier one.
  const yes = `Ja ${typeName.slice(-8)}`;
  await dialog.getByLabel('Option 1', { exact: true }).fill(yes);
  await dialog.getByLabel('Option 2', { exact: true }).fill('Nej');
  await dialog.getByRole('button', { name: 'Create type' }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByLabel('Question type')).toHaveText(new RegExp(typeName));
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Flyter is?');
  await page.getByLabel(yes, { exact: true }).check();
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The question is saved.' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Flyter is?' })).toBeVisible();
  await expect(page.getByText(typeName)).toBeVisible();

  // Hidden on the page of types, it stays with the question that has it.
  await page.goto('/question-types');
  await page.getByRole('button', { name: `Hide ${typeName}` }).click();
  await expect(page.getByRole('button', { name: `Show ${typeName} again` })).toBeVisible();
});
