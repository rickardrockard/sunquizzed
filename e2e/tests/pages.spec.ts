import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';
import { pagedQuiz, pick, press, shown } from '../paged-quiz';

// A game with info pages: one first, two between the questions and one last, with a phone that
// reloads on a page and one that joins on a page.

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  quiz = await pagedQuiz(request, [
    { page: 'Welcome' },
    'First?',
    { page: 'Part 2' },
    { page: 'How it works' },
    'Second?',
    { page: 'Thanks' },
  ]);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  expect((await request.delete(`/api/quizzes/${quiz.id}?version=${version}`)).status()).toBe(204);
});

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
/** The words of a page, which a phone and the big screen both show, under its hidden heading. */
async function onPage(page: Page, words: string) {
  await expect(shown(page)).toHaveText(words);
  await expect(heading(page)).toHaveText('Info page');
}

test('a game is played through its info pages', async ({ page: host, browser }) => {
  test.setTimeout(90_000);
  await host.goto(`/quizzes/${quiz.id}`);
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;
  const join = async (nickname: string) => {
    const phone = await (
      await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true })
    ).newPage();
    await phone.goto(`/play/${pin}`);
    await phone.locator('#nickname').fill(nickname);
    await phone.locator('button[type=submit]').click();
    return phone;
  };
  const anna = await join('Anna');
  await expectJoined(anna, 'Anna');

  // The first page: before any question.
  await press(host, 'Start the game');
  await onPage(host, 'Welcome');
  await expect(host.getByText(/Question \d of \d/)).toHaveCount(0);
  await onPage(anna, 'Welcome');
  await expect(anna.getByText('The host goes on.')).toBeVisible();

  // Before the first question, the list of players and the dialog to end the game work.
  await press(host, 'Players');
  await expect(host.getByRole('dialog').getByText('Anna')).toBeVisible();
  await press(host, 'Close');
  await press(host, 'End the game');
  await press(host, 'Keep playing');

  await anna.reload();
  await onPage(anna, 'Welcome');

  await press(host, 'Next');
  await pick(anna, 'True');
  await press(host, 'Show the leaderboard');
  // A page comes next, and the button says no more than that it goes on.
  await press(host, 'Next');

  await onPage(host, 'Part 2');
  await expect(heading(host)).toBeFocused();
  // One who joins during a page is in from the next question.
  const bo = await join('Bo');
  await onPage(bo, 'Part 2');
  // Two pages stand together: a double press takes one step.
  await host.waitForTimeout(600);
  await host.getByRole('button', { name: 'Next', exact: true }).dblclick();
  await onPage(host, 'How it works');
  await onPage(anna, 'How it works');
  await onPage(bo, 'How it works');
  await expect(heading(anna)).toBeFocused();
  await host.reload();
  await onPage(host, 'How it works');

  await press(host, 'Next');
  await pick(anna, 'True');
  await pick(bo, 'False');
  await expect(bo.getByText('That was the last question. The host goes on.')).toBeVisible();
  // The last question: a page stands before the final result.
  await press(host, 'Next');
  await onPage(host, 'Thanks');
  await onPage(bo, 'Thanks');
  await press(host, 'Show the final result');
  await expect(heading(host)).toHaveText('Congratulations, Anna!');
  await expect(heading(anna)).toHaveText('You won!');
});
