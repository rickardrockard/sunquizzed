import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { join } from '../live-game';
import { test } from '../host';

// A host makes three groups of answers in one question, opens it again, and a player answers it.

let quiz: { id: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Groups ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = { id: (await created.json()).id };
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

test('a question with three groups is made in the studio and answered', async ({
  browser,
  page,
  request,
}) => {
  await page.goto(`/quizzes/${quiz.id}/studio/new`);
  await page.getByRole('button', { name: /Pick the right answer/ }).click();
  const area = (n: number) => page.getByRole('region', { name: `Area ${n}`, exact: true });
  const addGroup = page.getByRole('button', { name: 'Add a group of answers' });

  await test.step('three groups', async () => {
    await page
      .getByRole('textbox', { name: 'Write your question or a text' })
      .fill('Which country?');
    await area(2).getByRole('textbox', { name: 'Answer 1' }).fill('Norway');
    await area(2).getByRole('textbox', { name: 'Answer 2' }).fill('Sweden');
    for (const [name, first, second, head] of [
      ['Which capital?', 'Oslo', 'Bergen', 3],
      ['Which river?', 'Glomma', 'Klarälven', 5],
    ] as const) {
      await addGroup.click();
      await area(head).getByRole('textbox').fill(name);
      await area(head + 1)
        .getByRole('textbox', { name: 'Answer 1' })
        .fill(first);
      await area(head + 1)
        .getByRole('textbox', { name: 'Answer 2' })
        .fill(second);
    }
    await expect(page.getByText('Area 2: mark what is right.').first()).toBeVisible();
    for (const n of [2, 4, 6]) {
      await page.getByRole('button', { name: `Right: answer A, area ${n}` }).click();
    }
  });

  await test.step('tried, saved and opened again', async () => {
    await page.getByRole('button', { name: 'Save question' }).click();
    await expect(page.getByRole('dialog')).toContainText('The question is saved in your quiz');
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    for (const n of [2, 4, 6]) {
      await expect(
        page.getByRole('button', { name: `Right: answer A, area ${n}` }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
    const { questions } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
    expect(questions[0].design.asks).toHaveLength(3);
    await page.goto(`/quizzes/${quiz.id}`);
  });

  await test.step('played', async () => {
    await page.getByRole('button', { name: 'Start game', exact: true }).click();
    await expect(page).toHaveURL(/\/host\/\d{6}$/);
    const pin = new URL(page.url()).pathname.split('/').pop()!;
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const phone = await context.newPage();
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill('Anna');
    await phone.getByRole('button', { name: 'Join', exact: true }).click();
    // A second player, so that the question stays open after the first has answered.
    await join(request, pin, 'Bo');
    await page.getByRole('button', { name: 'Start the game' }).click();
    const option = (name: RegExp) => phone.locator('app-design-view').getByRole('button', { name });
    await expect(option(/Norway/)).toBeVisible({ timeout: 10_000 });
    // What has just appeared takes no press for a moment.
    await phone.waitForTimeout(500);
    await option(/Norway/).click();
    await option(/Oslo/).click();
    await option(/Glomma/).click();
    // One button sends all the groups.
    await phone.getByRole('button', { name: 'Send answer (3 of 3)' }).click();
    await expect(phone.getByText('Your answer has arrived.')).toBeVisible();
    await context.close();
  });
});
