import type { Page } from '@playwright/test';

/**
 * A question of the old kind, from the quiz's page: "Add question" leads to the studio, whose
 * "Other types" lead back to the old editor.
 */
export async function addOldQuestion(page: Page, type: string): Promise<void> {
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: type, exact: true }).click();
}
