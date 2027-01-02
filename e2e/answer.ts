// Every answer is confirmed (ADR 0038): a press on an answer only chooses it.
import { type Page } from '@playwright/test';

/** The button that sends, in both languages; with several parts it also says how many are done. */
export const sendButton = (page: Page) =>
  page.getByRole('button', { name: /^(Send answer|Skicka svar)( \(|$)/ });

/** Sends what has been chosen. */
export const send = (page: Page) => sendButton(page).click();

/** Chooses the answer with this name, and sends it. */
export async function answer(page: Page, name: string | RegExp) {
  await page.getByRole('button', { name }).click();
  await send(page);
}
