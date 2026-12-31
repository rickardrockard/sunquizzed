import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

// A picture from the browser into a question, and a file deleted on "Your files".

let title: string;

test.beforeEach(() => {
  title = `E2E Bilder ${randomUUID()}`;
});

/** The quiz takes its file with it. The other files go with the host's account. */
test.afterEach(async ({ request }) => {
  const list = await request.get('/api/quizzes');
  const { quizzes } = await list.json();
  const quiz = quizzes.find((other: { title: string }) => other.title === title);
  if (quiz) {
    await request.delete(`/api/quizzes/${quiz.id}?version=${quiz.version}`);
  }
});

/** A photo of 15 megapixels, more than the server takes as it is. */
async function photo(page: Page, name: string) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 5000;
    canvas.height = 3000;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'teal';
    context.fillRect(0, 0, 5000, 3000);
    context.fillStyle = 'gold';
    context.fillRect(500, 500, 2000, 2000);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

test('a host puts a picture in a question, and deletes a file', async ({ page }) => {
  const first = `${randomUUID()}.png`;
  const second = `${randomUUID()}.png`;
  await page.goto('/quizzes');
  await page.getByLabel('Title of a new quiz').fill(title);
  await page.getByRole('button', { name: 'Create quiz' }).click();
  await page.getByRole('link', { name: title, exact: true }).click();

  await page.getByRole('button', { name: 'Add question' }).click();
  await page.getByRole('button', { name: /True or false A question/ }).click();
  await page.getByRole('textbox', { name: 'Write your question or a text' }).fill('Vilken flagga?');
  await page.getByRole('button', { name: 'Right: answer A' }).click();

  const picture = page.getByRole('img', { name: 'Change picture' });
  const upload = async (button: Locator, name: string) => {
    const file = await photo(page, name);
    await button.click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'From your device…' }).click();
    await (await chooser).setFiles(file);
    // Made smaller in the browser and by the server.
    await expect
      .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBe(1600);
  };
  await upload(page.getByRole('button', { name: 'Choose a picture' }), first);
  // Replaced before saving, so that no question ever uses the first one.
  const before = await picture.getAttribute('src');
  await upload(picture, second);
  await expect(picture).not.toHaveAttribute('src', before!);
  await page.getByRole('button', { name: 'Save question' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();

  await page.getByRole('link', { name: 'Your quizzes' }).click();
  await page.getByRole('link', { name: 'Your files' }).click();
  const item = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(item(first)).toContainText('Not used by any quiz');
  await expect(item(second).getByRole('link', { name: title })).toBeVisible();
  await expect(page.getByRole('button', { name: `Delete ${second}` })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await page.getByRole('button', { name: `Delete ${first}` }).click();
  await page.getByRole('button', { name: 'Yes, delete the file' }).click();
  await expect(item(first)).toHaveCount(0);
  await page.reload();
  await expect(item(second)).toBeVisible();
  await expect(item(first)).toHaveCount(0);
});
