import { expect, type Page } from '@playwright/test';

/** The phone says that it has joined, and under which nickname. */
export async function expectJoined(page: Page, nickname: string, swedish = false) {
  const name = `${swedish ? 'Välkommen' : 'Welcome'}, ${nickname}!`;
  await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
}
