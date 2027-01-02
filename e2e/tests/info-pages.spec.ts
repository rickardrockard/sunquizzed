import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { choice } from '../questions';

// A host makes info pages between the questions of a quiz, on a phone: both kinds, moves one and
// opens it again.

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Info pages ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  let { id, version } = await created.json();
  quiz = { id, title };
  for (const asked of ['Is Oslo in Norway?', 'Is Bergen in Sweden?']) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 20,
        readingTimeSeconds: 3,
        maxPoints: 1000,
        design: choice(asked, ['Yes', 'No'], ['a']),
      },
    });
    expect(added.ok()).toBe(true);
    ({ version } = await added.json());
  }
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

const headings = (page: Page) => page.locator('.questions h2');

test('both kinds of info page are made, one is moved and opened again', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/quizzes/${quiz.id}`);
  const texts = page.getByRole('textbox', { name: 'Write a text' });

  const add = async (start: RegExp) => {
    await page.getByRole('button', { name: 'Add question' }).click();
    await page.getByRole('button', { name: start }).click();
  };
  const save = async () => {
    await page.getByRole('button', { name: 'Save page' }).click();
    await expect(page.getByRole('dialog')).toContainText('The info page is saved in your quiz');
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
  };

  await test.step('a new section', async () => {
    await add(/^New section/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('New info page');
    await expect(page.getByText('Left to do:')).toBeVisible();
    await texts.first().fill('Part 2: Capitals');
    await expect(page.getByText('The page is ready.')).toBeVisible();
    await page.getByRole('button', { name: 'Big screen' }).click();
    await expect(page.locator('app-studio-preview .tv')).toContainText('Part 2: Capitals');
    await expect(page.locator('app-studio-preview .tv')).toContainText('Next');
    await page.getByRole('button', { name: 'Phone' }).click();
    await expect(page.locator('app-studio-preview .mob')).toContainText('The host goes on.');
    await save();
  });

  await test.step('instructions', async () => {
    await add(/^Instructions/);
    await expect(texts.first()).toHaveValue('How it works');
    await texts.nth(1).fill('Faster right answers score more.');
    await save();
  });

  await expect(headings(page)).toHaveText([
    'Is Oslo in Norway?',
    'Is Bergen in Sweden?',
    'Part 2: Capitals',
    'How it works',
  ]);
  await expect(page.getByText('2 questions')).toBeVisible();

  await test.step('the section is moved between the questions', async () => {
    const up = page
      .locator('.questions > li', { hasText: 'Part 2: Capitals' })
      .getByRole('button', { name: 'Move up info page' });
    await up.click();
    await expect(page.getByText('The info page is now before question 2.')).toBeVisible();
    await expect(headings(page)).toHaveText([
      'Is Oslo in Norway?',
      'Part 2: Capitals',
      'Is Bergen in Sweden?',
      'How it works',
    ]);
    await expect(page.getByRole('button', { name: 'Edit question 2' })).toBeVisible();
  });

  await test.step('and opened again, changed and saved with the same ids', async () => {
    const stored = async () => (await request.get(`/api/quizzes/${quiz.id}`)).json();
    const before = (await stored()).questions[1];
    await page
      .locator('.questions > li', { hasText: 'Part 2: Capitals' })
      .getByRole('button', { name: 'Edit info page' })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Info page');
    await expect(texts.first()).toHaveValue('Part 2: Capitals');
    await texts.first().fill('Part 2: Cities');
    await save();
    await expect(headings(page).nth(1)).toHaveText('Part 2: Cities');
    const after = (await stored()).questions[1];
    expect(after.id).toBe(before.id);
    expect(after.design.rows[0][0].id).toBe(before.design.rows[0][0].id);
    expect(after.design.rows[0][0].blocks[0].id).toBe(before.design.rows[0][0].blocks[0].id);
    expect(after.design.asks).toEqual([]);
    expect(after).not.toHaveProperty('maxPoints');
  });
});
