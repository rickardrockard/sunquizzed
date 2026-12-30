import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { deleteUsers, newUser, refuseToTakeQuizzes, register } from '../login';
import { png, remove, sound, upload, video } from '../media';

// Uploaded files through the app's nginx, which takes them in and serves them.
test.beforeAll(refuseToTakeQuizzes);

/** Loads the sound in the page, jumps into it, and tells where it then is. */
const seek = (page: Page, url: string) =>
  page.evaluate(async (source) => {
    const audio = new Audio(source);
    const next = (name: string) =>
      new Promise((resolve, reject) => {
        audio.addEventListener(name, resolve, { once: true });
        audio.addEventListener('error', () => reject(new Error('no sound')), { once: true });
      });
    await next('loadedmetadata');
    const sought = next('seeked');
    audio.currentTime = 3;
    await sought;
    return { at: audio.currentTime, duration: audio.duration };
  }, url);

test('files are uploaded, served safely and in ranges, and deleted', async ({ page, baseURL }) => {
  const base = baseURL!;
  const request = page.request;
  const user = newUser();
  const made: string[] = [];
  try {
    await register(request, base, user);
    const stored = async (data: Buffer) => {
      const response = await upload(request, base, data);
      expect(response.status(), await response.text()).toBe(201);
      const file = await response.json();
      made.push(file.file);
      return file;
    };

    const image = await stored(png(1700, 1000));
    expect(image.bytes).toBeLessThanOrEqual(300_000);
    expect(image.width).toBeLessThanOrEqual(1600);
    const served = await request.get(`${base}/media/${image.file}`);
    expect((await served.body()).length).toBe(image.bytes);
    expect(served.headers()).toMatchObject({
      'content-type': 'image/jpeg',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cross-origin-resource-policy': 'same-origin',
      'cache-control': 'private, max-age=86400, immutable',
    });
    await page.goto('/');
    const width = await page.evaluate(async (source) => {
      const shown = new Image();
      shown.src = source;
      await shown.decode();
      return shown.naturalWidth;
    }, `/media/${image.file}`);
    expect(width).toBe(image.width);

    for (const [data, type] of [
      [sound(200), 'audio/mpeg'],
      [video(), 'video/mp4'],
    ] as const) {
      const file = await stored(data);
      const part = await request.get(`${base}/media/${file.file}`, {
        headers: { Range: 'bytes=100-199' },
      });
      expect(part.status()).toBe(206);
      expect(part.headers()['content-type']).toBe(type);
      expect(part.headers()['content-range']).toBe(`bytes 100-199/${file.bytes}`);
      expect((await part.body()).length).toBe(100);
    }
    const jumped = await seek(page, `/media/${made[1]}`);
    expect(jumped.at).toBeCloseTo(3, 0);
    expect(jumped.duration).toBeGreaterThan(5);

    // Turned away by nginx, by its size, and by the backend, by its kind: both say which.
    for (const size of [16, 6]) {
      const large = Buffer.alloc(size * 1024 * 1024);
      png(4, 4).copy(large);
      const refused = await upload(request, base, large);
      expect(refused.status()).toBe(413);
      expect(await refused.json()).toMatchObject({ code: 'file_too_large' });
    }
    const svg = await upload(request, base, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    expect(svg.status()).toBe(415);

    // Only the names that the server gives lead to a file.
    for (const path of [
      `${randomUUID()}.jpg`,
      `${image.file}.svg`,
      image.file.replace('.jpg', '.html'),
      '',
      'upload-1.tmp',
      '..%2f..%2fetc%2fpasswd',
    ]) {
      expect((await request.get(`${base}/media/${path}`)).status(), path).toBeGreaterThanOrEqual(400);
    }

    expect((await remove(request, base, image.file)).status()).toBe(204);
    expect((await request.get(`${base}/media/${image.file}`)).status()).toBe(404);
  } finally {
    for (const file of made) await remove(request, base, file);
    await deleteUsers(request, user.username);
  }
});

test('a guest cannot upload', async ({ request, baseURL }) => {
  const response = await request.post(`${baseURL}/api/media`, { data: sound(10) });
  expect(response.status()).toBe(401);
});
