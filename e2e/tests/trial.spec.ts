import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';

const MULTIPLE_CHOICE = '0d7835a3-52f2-4291-9a76-09498e903d3f';

/** A question of a type, and one with a design. */
let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Trial ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = { id, title };
  const timing = { timeLimitSeconds: 60, readingTimeSeconds: 0, maxPoints: 1000 };
  const questions = [
    {
      ...timing,
      id: randomUUID(),
      typeId: MULTIPLE_CHOICE,
      content: [{ text: 'Which are capitals?' }],
      input: {
        options: [
          { id: 'a', text: 'Oslo' },
          { id: 'b', text: 'Bergen' },
          { id: 'c', text: 'Stockholm' },
          { id: 'd', text: 'Gothenburg' },
        ],
      },
      scoring: { correct: ['a', 'c'] },
    },
    {
      ...timing,
      id: randomUUID(),
      design: {
        rows: [
          [{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: 'Where is Oslo?' }] }],
          [
            {
              id: 'a2',
              blocks: [
                { id: 'b2', block: 'text', text: 'Norway' },
                { id: 'b3', block: 'text', text: 'Sweden' },
              ],
            },
          ],
        ],
        asks: [{ id: 'k1', do: 'click', blocks: ['b2', 'b3'], pick: 'one', right: ['b2'] }],
      },
    },
  ];
  for (const [index, data] of questions.entries()) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version + index}`, {
      data,
    });
    expect(added.status()).toBe(201);
  }
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

test('a host tries a whole quiz alone, and nothing of it stays', async ({ page, request }) => {
  await // Taller than the phone's frame: what a page takes from the window must not reach into it.
  await page.setViewportSize({ width: 1920, height: 1200 });
  await page.goto(`/quizzes/${quiz.id}`);
  await page.getByRole('button', { name: 'Try', exact: true }).click();

  const phone = page.frameLocator('iframe[data-side="phone"]');
  const screen = page.frameLocator('iframe[data-side="screen"]');
  // A button that has just appeared takes no press for a moment.
  const press = async (button: ReturnType<typeof screen.getByRole>) => {
    await expect(button).toBeVisible();
    await page.waitForTimeout(700);
    await button.click();
  };

  await press(phone.getByRole('button', { name: /Oslo/ }));
  await expect(page.locator('iframe[data-side="phone"]')).toBeInViewport({ ratio: 1 });
  const send = phone.getByRole('button', { name: 'Send 1 answer' });
  await expect(send).toBeInViewport({ ratio: 1 });
  await press(send);
  await press(screen.getByRole('button', { name: 'Show the leaderboard' }));
  await press(screen.getByRole('button', { name: 'Next question' }));
  await press(phone.getByRole('button', { name: /Norway/ }));
  await press(screen.getByRole('button', { name: 'Show the final result' }));

  await expect(page.getByText('That was the last question.')).toBeVisible();
  await expect(phone.getByRole('link')).toHaveCount(0);
  await expect(screen.getByRole('link')).toHaveCount(0);
  expect((await (await request.get('/api/games')).json()).games).toEqual([]);
  expect((await (await request.get('/api/results/hosted')).json()).games).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ quizTitle: quiz.title })]),
  );

  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(phone.getByRole('button', { name: /Oslo/ })).toBeVisible();
  await page.getByRole('link', { name: 'Back to the quiz' }).click();
  await expect(page).toHaveURL(`${new URL(page.url()).origin}/quizzes/${quiz.id}`);
  await expect(page.getByRole('heading', { level: 1, name: quiz.title })).toBeVisible();

  // On a phone the bar is one row.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('button', { name: 'Try', exact: true }).click();
  await expect(phone.getByRole('button', { name: /Oslo/ })).toBeVisible();
  const tops = await page
    .locator('app-trial header .button:visible')
    .evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
  expect(new Set(tops).size).toBe(1);
});
