import { expect, type Page } from '@playwright/test';
import { test } from '../host';

// Practising a ready-made quiz alone: naming with mistakes, only what was wrong, and the best result.

const READY = 'Countries of South America';

test.use({ viewport: { width: 390, height: 844 } });

/** What has just appeared takes no press for a moment. */
const settle = (page: Page) => page.waitForTimeout(500);

/** Names the next mark. "Next" takes the nearest one without a name. */
async function name(page: Page, country: string) {
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const field = page.locator('app-suggest-field input');
  await field.fill(country);
  await page.locator('.d-suggestion').getByText(country, { exact: true }).click();
  await expect(field).toBeHidden();
}

test('each country is told right or wrong as it is named, and keeps its first name', async ({
  page,
}) => {
  await page.goto('/quizzes');
  await page.getByRole('button', { name: `Practise “${READY}”` }).click();
  await expect(page.getByRole('checkbox', { name: 'Show right or wrong at once' })).toBeChecked();
  const verdict = page.getByRole('status').filter({ hasText: /^\s*(Correct|Wrong answer)\s*$/ });
  await name(page, 'Bolivia');
  await expect(verdict).toBeVisible();
  // One name for two marks: at least one of them is wrong, and says what is right.
  await name(page, 'Bolivia');
  await expect(page.getByText(/✗ .+ \(you wrote Bolivia\)/).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText(/✗ .+ \(you wrote Bolivia\)/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Send answer \(2 of \d+/ })).toBeVisible();
});

test('some countries are named wrong, only those are practised, and the best is shown', async ({
  page,
}) => {
  await page.goto('/quizzes');
  await page.getByRole('button', { name: `Practise “${READY}”` }).click();
  await expect(page).toHaveURL(/\/practice\/south-america-countries$/);
  // Told only at the end, as with the switch off.
  await page.getByRole('checkbox', { name: 'Show right or wrong at once' }).uncheck();
  // One name for two marks: at least one of them is wrong.
  await name(page, 'Bolivia');
  await name(page, 'Bolivia');
  // Nothing is lost by a reload.
  await page.reload();
  const done = page.getByRole('button', { name: /^Send answer \(2 of \d+/ });
  const count = Number((await done.textContent())!.match(/of (\d+)/)![1]);
  await done.click();
  await page.getByRole('button', { name: /^Send with \d+ missing/ }).click({ delay: 900 });
  const tally = page.getByText(/\d+ right, \d+ wrong, \d+ missed/);
  const [right, wrong] = (await tally.textContent())!.match(/\d+/g)!.map(Number);
  expect(wrong).toBeGreaterThan(0);

  await settle(page);
  await page.getByRole('button', { name: 'See the result' }).click();
  await expect(page.getByText(`${right} of ${count} right`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Your best: ${right} of ${count} right`)).toBeVisible();

  await settle(page);
  await page.getByRole('button', { name: 'Practise what was wrong' }).click();
  await expect(page.getByText('Only what was wrong')).toBeVisible();
  await expect(
    page.getByRole('button', { name: new RegExp(`\\(${right} of ${count}\\)`) }),
  ).toBeVisible();
  if (right) {
    await expect(page.getByText(`${right} already right`)).toBeVisible();
  }

  await page.getByRole('link', { name: 'Stop practising' }).click();
  await expect(page.getByText(`Best: ${right} of ${count} right`)).toBeVisible();
});

test('a press on the map of Africa selects the country under it', async ({ page }) => {
  await page.goto('/quizzes');
  await page.getByRole('button', { name: 'Practise “Countries of Africa”' }).click();
  const next = page.getByRole('button', { name: 'Next', exact: true });
  const canvas = page.locator('app-map canvas');
  const field = page.locator('app-suggest-field input');
  // The quiz's view, all of it in the map: west -20, south -36, east 53, north 38.
  const mercator = (lat: number) =>
    (-Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
  const middle = (mercator(-36) + mercator(38)) / 2;
  for (const [country, lon, lat, beside] of [
    // Beside the middle of Burundi, at 29.9 east and 3.4 south.
    ['Tanzania', 29.9, -3.4, 17],
    // As far north of the middle of the map as Burundi and Eswatini are south of it.
    ['South Sudan', 29.9, 5.9, 0],
    ['Egypt', 31.45, 30, 0],
  ] as const) {
    await expect(next).toBeVisible();
    await settle(page);
    const box = (await canvas.boundingBox())!;
    const scale = Math.min(box.width / 73, box.height / (mercator(-36) - mercator(38)));
    await canvas.click({
      position: {
        x: box.width / 2 + (lon - 16.5) * scale + beside,
        y: box.height / 2 + (mercator(lat) - middle) * scale,
      },
    });
    await field.fill(country);
    await page.locator('.d-suggestion').getByText(country, { exact: true }).click();
    await expect(field).toBeHidden();
    await expect(page.getByRole('status').filter({ hasText: 'Correct answer' })).toBeVisible();
    await expect(page.getByText(`(you wrote ${country})`)).toBeHidden();
  }
});
