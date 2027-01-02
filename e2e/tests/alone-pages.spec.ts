import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { pagedQuiz, pick, press, shown } from '../paged-quiz';

// Info pages for whoever plays alone: in a quiz shared by a link, and in practice.

const ENTRIES = [
  { page: 'Welcome' },
  { page: 'How it works' },
  'Is Oslo in Norway?',
  { page: 'Halfway' },
  'Is Bergen in Sweden?',
  { page: 'Thank you' },
];

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  quiz = await pagedQuiz(request, ENTRIES);
});

test.afterEach(async ({ request }) => {
  const { shares } = await (await request.get('/api/shares')).json();
  for (const { id, quizId } of shares as { id: string; quizId: string }[]) {
    if (quizId === quiz.id) await request.delete(`/api/shares/${id}`);
  }
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

/** The page is there under its heading. */
async function seesPage(page: Page, words: string) {
  await expect(shown(page)).toHaveText(words);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Info page');
}

test('a guest goes through the pages of a shared quiz with “Next”', async ({
  browser,
  request,
}) => {
  const made = await request.post('/api/shares', { data: { quizId: quiz.id } });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  });
  const guest = await context.newPage();
  await guest.goto(`/q/${id}`);
  await guest.getByLabel('Nickname').fill('Åsa');
  await guest.getByRole('button', { name: 'Start', exact: true }).click();

  await seesPage(guest, 'Welcome');
  await expect(guest.locator('app-steps')).toBeHidden();
  await press(guest, 'Next');
  await seesPage(guest, 'How it works');
  await expect(guest.getByRole('heading', { level: 1 })).toBeFocused();
  await guest.reload();
  await seesPage(guest, 'How it works');
  await press(guest, 'Next');

  await pick(guest, 'True');
  await press(guest, 'Next');
  await seesPage(guest, 'Halfway');
  await expect(guest.locator('app-steps')).toBeVisible();
  await press(guest, 'Next');

  await pick(guest, 'False');
  await press(guest, 'Next');
  await seesPage(guest, 'Thank you');
  await press(guest, 'See the result');
  await expect(guest.getByRole('heading', { name: 'You won!' })).toBeVisible();
  await expect(guest.getByText('1,000 points')).toBeVisible();
  await context.close();
});

test('whoever practises sees the pages, also after a reload, and none of what was wrong', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/quizzes/${quiz.id}/practice`);
  await seesPage(page, 'Welcome');
  await expect(page.locator('app-steps')).toBeHidden();
  await press(page, 'Next');
  await seesPage(page, 'How it works');
  await page.reload();
  await seesPage(page, 'How it works');
  await press(page, 'Next');

  await expect(page.getByText('Question 1 of 2').last()).toBeVisible();
  // The first option is the right one: this one is wrong, so that there is a round of it.
  await pick(page, 'False');
  await press(page, 'Next');
  await seesPage(page, 'Halfway');
  await press(page, 'Next');
  await pick(page, 'True');
  let sent = 0;
  page.on('request', (each) => {
    if (each.url().endsWith('/api/practice/results')) sent++;
  });
  await press(page, 'Next');
  await seesPage(page, 'Thank you');
  // The result is kept already: whoever stops on the page loses nothing.
  await expect
    .poll(async () => (await (await request.get('/api/practice/best')).json()).best)
    .toContainEqual(expect.objectContaining({ quizId: quiz.id, right: 1, parts: 2 }));
  await page.reload();
  await seesPage(page, 'Thank you');
  await press(page, 'See the result');
  await expect(page.getByText('1 of 2 right', { exact: true })).toBeVisible();
  await expect(page.getByText('Your best: 1 of 2 right')).toBeVisible();
  expect(sent).toBe(1);

  await press(page, 'Practise what was wrong');
  await expect(page.getByText('Only what was wrong')).toBeVisible();
  await pick(page, 'True');
  await press(page, 'See the result');
  await press(page, 'Practise all again');
  await seesPage(page, 'Welcome');
});
