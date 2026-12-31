import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';
import { choice } from '../questions';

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

test('a host creates, edits, reorders and deletes a quiz', async ({ page, request }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Your quizzes' }).click();
  await page.getByLabel('Title of a new quiz').fill(title);
  await page.getByRole('button', { name: 'Create quiz' }).click();
  await page.getByRole('link', { name: title, exact: true }).click();

  const sentence = page.getByRole('textbox', { name: 'Write your question or a text' });
  const saveAndBack = async () => {
    await page.getByRole('button', { name: 'Save question' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
  };

  // Questions are made in the studio (studio.spec.ts), so three are put in as they are stored.
  await test.step('have three questions', async () => {
    const designs = [
      choice('Vilka städer ligger i Sverige?', ['Göteborg', 'Oslo', 'Åre'], ['a', 'c']),
      choice('Östersjön är ett hav.', ['Sant', 'Falskt']),
      choice('Vad heter Sveriges huvudstad?', ['Stockholm', 'Uppsala']),
    ];
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    const id = page.url().split('/').pop()!;
    for (const [i, design] of designs.entries()) {
      const added = await request.post(`/api/quizzes/${id}/questions?version=${i + 1}`, {
        data: {
          id: randomUUID(),
          timeLimitSeconds: 20,
          readingTimeSeconds: 3,
          maxPoints: 1000,
          design,
        },
      });
      expect(added.status()).toBe(201);
    }
    await page.reload();
    await expect(question(page, 3)).toContainText('20 seconds · 1,000 points');
    await expect(question(page, 3).getByRole('listitem')).toHaveText([
      'AStockholm Correct',
      'BUppsala',
    ]);
  });

  await test.step('edit two questions', async () => {
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await sentence.fill('Vilka <b>städer</b> ligger i Sverige? Välj alla.');
    await page.getByText('Time and points').click();
    await page.getByLabel('Time limit in seconds').fill('45');
    await page.getByLabel('Delay in seconds').fill('10');
    await page.getByLabel('Points', { exact: true }).fill('1500');
    await saveAndBack();

    await page.getByRole('button', { name: 'Edit question 2' }).click();
    await sentence.fill('Vänern är ett hav.');
    await saveAndBack();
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
    await expect(first).toContainText('20 seconds · 1,000 points');
    await expect(first.getByRole('listitem')).toHaveText(['ASant Correct', 'BFalskt']);

    const second = question(page, 2);
    // Markup is shown as the text it is.
    await expect(
      second.getByText('Vilka <b>städer</b> ligger i Sverige? Välj alla.', { exact: true }),
    ).toBeVisible();
    await expect(second).toContainText('45 seconds · 1,500 points');
    await expect(second.getByRole('listitem')).toHaveText([
      'AGöteborg Correct',
      'BOslo',
      'CÅre Correct',
    ]);
    await page.getByRole('button', { name: 'Edit question 2' }).click();
    await page.getByText('Time and points').click();
    await expect(page.getByLabel('Delay in seconds')).toHaveValue('10');
    await page.getByRole('link', { name: 'Back to the quiz' }).click();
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
