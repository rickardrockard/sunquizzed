// The suggestion to add an info page, and the buttons that add one, on a phone and a computer
// (docs/contracts/pages.md).
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { test } from '../host';
import { choice } from '../questions';

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Rules ${randomUUID().slice(0, 8)}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.ok()).toBe(true);
  let { id, version } = (await created.json()) as { id: string; version: number };
  quiz = { id, title };
  // The third and fourth have no time limit: the rules change before the third and the fifth.
  for (let number = 1; number <= 5; number++) {
    const question = {
      design: choice(`Question number ${number}?`, ['Yes', 'No']),
      timeLimitSeconds: 20,
      readingTimeSeconds: 0,
      maxPoints: 1000,
    };
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
      data: { id: randomUUID(), ...question, timing: number === 3 || number === 4 ? 'none' : null },
    });
    expect(added.ok()).toBe(true);
    ({ version } = (await added.json()) as { version: number });
  }
});

test.afterEach(async ({ request }) => {
  const latest = await request.get(`/api/quizzes/${quiz.id}`);
  const { version } = (await latest.json()) as { version: number };
  expect((await request.delete(`/api/quizzes/${quiz.id}?version=${version}`)).status()).toBe(204);
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The button, link or field that lies at the middle of where this one is. */
async function at(page: Page, place: Locator): Promise<() => Promise<string | null>> {
  const box = (await place.boundingBox())!;
  return () =>
    page.evaluate(
      ([x, y]) =>
        document.elementFromPoint(x, y)?.closest('button, a, input')?.textContent?.trim() ?? null,
      [box.x + box.width / 2, box.y + box.height / 2],
    );
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 1280, height: 800 },
]) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('a page is suggested, added and declined', async ({ page }) => {
      await page.goto(`/quizzes/${quiz.id}`);
      const add = button(page, 'Add an info page before question 3');
      const decline = button(page, 'No thanks, no info page for the change before question 5');
      await expect(add).toBeVisible();
      await expect(page.getByText('The rules change here.')).toHaveCount(2);

      await add.scrollIntoViewIfNeeded();
      const underAdd = await at(page, add);
      await add.click();
      await expect(page.getByRole('heading', { name: 'New rules' })).toBeFocused();
      await expect(page.getByText('No time limit.')).toBeVisible();
      // A second press in the same place hits nothing.
      expect(await underAdd()).toBeNull();

      await decline.scrollIntoViewIfNeeded();
      const underDecline = await at(page, decline);
      await decline.click();
      await expect(page.getByText('The rules change here.')).toHaveCount(0);
      expect(await underDecline()).toBeNull();

      await page.reload();
      await expect(page.getByRole('heading', { name: 'New rules' })).toBeVisible();
      await expect(page.getByText('The rules change here.')).toHaveCount(0);
    });

    test('a page is added before a question, and last', async ({ page }) => {
      await page.goto(`/quizzes/${quiz.id}`);
      await button(page, 'Info page before question 2').click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'New info page before question 2',
      );
      await expect(page.getByRole('button', { name: /^Empty question/ })).toHaveCount(0);
      await page.getByRole('button', { name: /^Instructions/ }).click();
      await page.getByRole('button', { name: 'Save page' }).click();
      await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
      await expect(page.locator('.questions h2').nth(1)).toHaveText('How it works');

      // The bar of a phone stays one row.
      const addQuestion = page.getByRole('button', { name: 'Add question' });
      const addPage = button(page, 'Add info page');
      await expect(addPage).toBeVisible();
      expect((await addPage.boundingBox())!.y).toBe((await addQuestion.boundingBox())!.y);
      await addPage.click();
      await page.getByRole('button', { name: /^New section/ }).click();
      await page.getByRole('textbox').first().fill('The end');
      await page.getByRole('button', { name: 'Save page' }).click();
      await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
      await expect(page.locator('.questions h2').last()).toHaveText('The end');
    });
  });
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 1280, height: 800 },
]) {
  test.describe(`where the rules alternate, at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('one press removes the lines that say the same, and nothing lands under it', async ({
      page,
      request,
    }) => {
      // Without a limit are now questions 3 and 4, and 6: the same is said before 3 and 6.
      let { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
      for (const timing of ['none', null]) {
        const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=${version}`, {
          data: {
            id: randomUUID(),
            design: choice(`Question ${timing ?? 'last'}?`, ['Yes', 'No']),
            timing,
            timeLimitSeconds: 20,
            readingTimeSeconds: 0,
            maxPoints: 1000,
          },
        });
        expect(added.ok()).toBe(true);
        ({ version } = await added.json());
      }
      await page.goto(`/quizzes/${quiz.id}`);
      await expect(page.getByText('The rules change here.')).toHaveCount(4);
      const decline = button(page, 'No thanks, no info page for the change before question 6');
      await decline.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const above = page.getByRole('heading', { name: 'Question number 5?' });
      const top = (await above.boundingBox())!.y;
      const under = await at(page, decline);

      await decline.click();

      await expect(page.getByRole('status')).toHaveText(
        'The same change is not suggested again: 2 lines are gone.',
      );
      await expect(page.getByText('The rules change here.').filter({ visible: true })).toHaveCount(2);
      // What is above has not moved, and no button has come under the finger.
      await page.waitForTimeout(300);
      expect((await above.boundingBox())!.y).toBeCloseTo(top, 0);
      expect(await under()).toBeNull();

      await page.reload();
      await expect(button(page, 'Edit question 6')).toBeVisible();
      await expect(page.getByText('The rules change here.')).toHaveCount(2);
    });
  });
}

test('the five actions of a question share a line at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/quizzes/${quiz.id}`);
  const names = [
    'Info page before question 1',
    'Move up question 1',
    'Move down question 1',
    'Edit question 1',
    'Delete question 1',
  ];
  await expect(button(page, names[0])).toBeVisible();

  const boxes = await Promise.all(
    names.map(async (name) => (await button(page, name).boundingBox())!),
  );
  expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
  for (const box of boxes) {
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
});
