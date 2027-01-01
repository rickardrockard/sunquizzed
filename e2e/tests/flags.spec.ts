import { expect, test } from '@playwright/test';

// Sweden's, from backend/src/main/resources/flags.json: a name, once made, is kept.
const FLAG = '/media/b86c5a51-3324-490f-ac3f-377ce22dd08b.webp';

test('a flag is served as an uploaded file, and no other .webp is', async ({ page, request }) => {
  const served = await request.get(FLAG);
  expect(served.status()).toBe(200);
  expect(served.headers()).toMatchObject({
    'content-type': 'image/webp',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
    'cross-origin-resource-policy': 'same-origin',
    'cache-control': 'private, max-age=86400, immutable',
  });
  await page.goto('/');
  const size = await page.evaluate(async (source) => {
    const shown = new Image();
    shown.src = source;
    await shown.decode();
    return [shown.naturalWidth, shown.naturalHeight];
  }, FLAG);
  expect(size).toEqual([1600, 1000]);
  for (const path of [
    '/media/00000000-0000-4000-8000-000000000000.webp',
    '/media/se.webp',
    '/flag.webp',
    '/i18n/flag.webp',
  ]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});
