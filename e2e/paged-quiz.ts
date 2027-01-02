// A quiz with info pages between its questions, made by request.
import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { answer } from './answer';
import { choice, infoPage } from './questions';

/** Of `page`, a text is an info page and a question is asked with the options `True` and `False`. */
export async function pagedQuiz(request: APIRequestContext, entries: ({ page: string } | string)[]) {
  // Named as the tests name theirs: the clean-up of the host removes it without a session.
  const title = `E2E Pages ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  for (const [index, entry] of entries.entries()) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version + index}`, {
      data:
        typeof entry === 'string'
          ? {
              id: randomUUID(),
              // The same points however fast.
              timing: 'limit',
              timeLimitSeconds: 60,
              readingTimeSeconds: 0,
              maxPoints: 1000,
              design: choice(entry, ['True', 'False']),
            }
          : { id: randomUUID(), design: infoPage(entry.page) },
    });
    expect(added.status()).toBe(201);
  }
  return { id, title };
}

/** The words that a question or a page shows first. */
export const shown = (page: Page) => page.locator('.d-words').first();

/** What has just appeared takes no press for a moment. */
export async function press(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true });
  await expect(button).toBeVisible();
  await page.waitForTimeout(600);
  await button.click();
}

/** Answers on a phone, once the options have been there long enough to be pressed. */
export async function pick(page: Page, option: 'True' | 'False') {
  await expect(page.getByRole('button', { name: option })).toBeVisible();
  await page.waitForTimeout(600);
  await answer(page, option);
}
