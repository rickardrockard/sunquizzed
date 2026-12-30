import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

/** Names this run's quiz, so that tests running at the same time do not meet. */
let title: string;

test.beforeEach(() => {
  title = `E2E Frågesport ${randomUUID()}`;
});

/** A failed test leaves its quiz behind; after a passing one there is nothing to remove. */
test.afterEach(async ({ request }) => {
  // A save still under way raises the version after it was read here: then the delete gets 409.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const list = await request.get('/api/quizzes');
    expect(list.ok(), 'list the quizzes to clean up').toBe(true);
    const { quizzes } = await list.json();
    const quiz = quizzes.find((other: { title: string }) => other.title === title);
    if (!quiz) {
      return;
    }
    const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${quiz.version}`);
    if (deleted.status() !== 409 || attempt === 3) {
      expect(deleted.status(), 'delete the quiz left behind').toBe(204);
      return;
    }
  }
});

/** The list item of one question. Its answers are list items too, but have no heading. */
function question(page: Page, number: number): Locator {
  const about = page.getByText(new RegExp(`^\\s*Question ${number} ·`));
  return page.getByRole('listitem').filter({ has: about });
}

async function save(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('status')).toHaveText('The question is saved.');
}

test('a host creates, edits, reorders and deletes a quiz', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Your quizzes' }).click();
  await page.getByLabel('Title of a new quiz').fill(title);
  await page.getByRole('button', { name: 'Create quiz' }).click();
  await page.getByRole('link', { name: title, exact: true }).click();

  const text = page.getByLabel('Question', { exact: true });
  const answer = (number: number) => page.getByLabel(`Answer ${number}`, { exact: true });
  const correct = (number: number) => page.getByLabel(`Answer ${number} is correct`);

  await test.step('add a multiple choice question', async () => {
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByLabel('Question type').selectOption({ label: 'Multiple choice' });
    await text.fill('Vilka städer ligger i Sverige?');
    await answer(1).fill('Göteborg');
    await answer(2).fill('Oslo');
    await page.getByRole('button', { name: 'Add answer' }).click();
    await answer(3).fill('Åre');
    await correct(1).check();
    await save(page);
  });

  await test.step('add a true or false question', async () => {
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByLabel('Question type').selectOption({ label: 'True or false' });
    await text.fill('Östersjön är ett hav.');
    await page.getByLabel('True', { exact: true }).check();
    await save(page);
  });

  await test.step('add a pick one question, where one answer is correct', async () => {
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByLabel('Question type').selectOption({ label: 'Pick one' });
    await text.fill('Vad heter Sveriges huvudstad?');
    await answer(1).fill('Stockholm');
    await answer(2).fill('Uppsala');
    await correct(2).check();
    await correct(1).check();
    await expect(correct(2)).not.toBeChecked();
    await save(page);
    await expect(question(page, 3)).toContainText('Pick one · 20 seconds · 1,000 points');
    await expect(question(page, 3).getByRole('listitem')).toHaveText([
      'AStockholm Correct',
      'BUppsala',
    ]);
  });

  await test.step('edit two questions', async () => {
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await text.fill('Vilka <b>städer</b> ligger i Sverige? Välj alla.');
    await answer(2).fill('Örebro');
    await correct(1).check();
    await correct(2).check();
    await page.getByLabel('Time limit in seconds').fill('45');
    await page.getByLabel('Delay in seconds').fill('10');
    await page.getByLabel('Points', { exact: true }).fill('1500');
    await save(page);

    await page.getByRole('button', { name: 'Edit question 2' }).click();
    await text.fill('Vänern är ett hav.');
    await page.getByLabel('False', { exact: true }).check();
    await save(page);
  });

  await test.step('move the second question first', async () => {
    await page.getByRole('button', { name: 'Move up question 2' }).click();
    await expect(page.getByRole('status')).toHaveText('The question is now number 1.');
  });

  await test.step('rename it where its questions are', async () => {
    title = `${title} igen`;
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByLabel('New title').fill(title);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(`Renamed to “${title}”.`);
  });

  await test.step('find everything as saved after a reload', async () => {
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'Vänern är ett hav.',
      'Vilka <b>städer</b> ligger i Sverige? Välj alla.',
      'Vad heter Sveriges huvudstad?',
    ]);

    const first = question(page, 1);
    await expect(first.getByText('Vänern är ett hav.', { exact: true })).toBeVisible();
    await expect(first).toContainText('True or false · 20 seconds · 1,000 points');
    await expect(first.getByRole('listitem')).toHaveText(['ATrue', 'BFalse Correct']);

    const second = question(page, 2);
    // Markup is shown as the text it is.
    await expect(
      second.getByText('Vilka <b>städer</b> ligger i Sverige? Välj alla.', { exact: true }),
    ).toBeVisible();
    await expect(second).toContainText('Multiple choice · 45 seconds · 1,500 points');
    await expect(second.getByRole('listitem')).toHaveText([
      'AGöteborg Correct',
      'BÖrebro Correct',
      'CÅre',
    ]);
    await page.getByRole('button', { name: 'Edit question 2' }).click();
    await expect(page.getByLabel('Delay in seconds')).toHaveValue('10');
    await page.getByRole('button', { name: 'Cancel' }).click();
  });

  await test.step('delete the quiz', async () => {
    await page.getByRole('link', { name: 'Your quizzes' }).click();
    await page.getByRole('button', { name: `Delete “${title}”` }).click();
    await page.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(page.getByRole('status')).toHaveText(`Deleted “${title}”.`);

    await page.reload();
    // The field's button is enabled, and so the list is here, before the absence means anything.
    await expect(page.getByRole('button', { name: 'Create quiz' })).toHaveAttribute(
      'aria-disabled',
      'false',
    );
    await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0);
  });
});
