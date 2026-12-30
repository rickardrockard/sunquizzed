import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { test } from '../host';
import { png, remove, sound, upload } from '../media';

/** Questions with a picture and with a sound, on the host's screen and a phone. */

const PICK_ONE_WITH_FILE = '9d4b2e07-6c1a-43f8-a5e2-8b7c0d1f6a35';

/** How far the middle of the screen can be scrolled. */
const hidden = (page: Page) =>
  page.locator('main').evaluate((main) => main.scrollHeight - main.clientHeight);
const boxes = async (page: Page, selector: string) =>
  Promise.all((await page.locator(selector).all()).map((box) => box.boundingBox()));
/** How far the sound has been played; -1 without one. */
const at = (page: Page) =>
  page.evaluate(() => document.querySelector('audio')?.currentTime ?? -1);

test('a question with a picture and one with a sound are played', async ({
  browser,
  asHost,
  request,
  baseURL,
}) => {
  const base = baseURL!;
  const files: string[] = [];
  const stored = async (data: Buffer) => {
    const response = await upload(request, base, data);
    expect(response.status(), await response.text()).toBe(201);
    const file: string = (await response.json()).file;
    files.push(file);
    return file;
  };
  const created = await request.post('/api/quizzes', { data: { title: `E2E ${randomUUID()}` } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  try {
    const picture = await stored(png(800, 500));
    const tune = await stored(sound(600));
    for (const [version, text, file] of [
      [1, 'What is in the picture?', picture],
      [2, 'What do you hear?', tune],
    ] as const) {
      const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
        data: {
          id: randomUUID(),
          typeId: PICK_ONE_WITH_FILE,
          timeLimitSeconds: 60,
          readingTimeSeconds: 0,
          maxPoints: 1000,
          content: [{ text }, { file }],
          input: {
            options: ['Oslo', 'Bergen', 'Umeå', 'Lund'].map((option, i) => ({
              id: 'abcd'[i],
              text: option,
            })),
          },
          scoring: { correct: ['a'] },
        },
      });
      expect(added.status(), await added.text()).toBe(201);
    }
    const game = await request.post('/api/games', { data: { quizId: id } });
    const { pin, token } = await game.json();
    const advance = async (state: string, questionNumber: number) => {
      const response = await request.post(`/api/games/${pin}/advance`, {
        headers: { 'Game-Token': token },
        data: { state, questionNumber },
      });
      expect(response.status(), await response.text()).toBe(204);
    };

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await asHost(context);
    const host = await context.newPage();
    await host.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [`sunquizzed.token.host.${pin}`, token],
    );
    await host.goto(`/host/${pin}`);
    const phone = await (
      await browser.newContext({ viewport: { width: 390, height: 750 }, hasTouch: true })
    ).newPage();
    const fetched: string[] = [];
    phone.on('request', (sent) => fetched.push(new URL(sent.url()).pathname));
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill('Anna');
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByRole('heading', { name: 'You’re in!' })).toBeVisible();

    // The picture is held back: nothing may move when it arrives.
    let arrive!: () => void;
    const held = new Promise<void>((resolve) => (arrive = resolve));
    for (const page of [host, phone]) {
      await page.route(`**/media/${picture}`, async (route) => {
        await held;
        await route.continue();
      });
    }
    await advance('LOBBY', 0);
    const hostOptions = 'app-choice-board li';
    const phoneOptions = 'button.answer';
    await expect(host.locator(hostOptions)).toHaveCount(4);
    await expect(phone.locator(phoneOptions)).toHaveCount(4);
    await host.evaluate(() => document.fonts.ready);
    await phone.evaluate(() => document.fonts.ready);
    const before = [await boxes(host, hostOptions), await boxes(phone, phoneOptions)];
    arrive();
    for (const page of [host, phone]) {
      const image = page.getByRole('img', { name: 'Picture for the question' });
      await expect(image).toHaveJSProperty('complete', true);
      await expect(image).toHaveJSProperty('naturalWidth', 800);
    }
    expect([await boxes(host, hostOptions), await boxes(phone, phoneOptions)]).toEqual(before);
    expect(await hidden(host)).toBeLessThanOrEqual(0);
    // On the big screen the picture takes the height that the question and the answers leave.
    const shown = (await host.getByRole('img', { name: 'Picture for the question' }).boundingBox())!;
    expect(shown.height).toBeGreaterThan(280);
    await expect(phone.locator(phoneOptions).last()).toBeInViewport({ ratio: 1 });
    // A larger screen has room for more than the picture's own 800 by 500, which it stops at.
    await host.setViewportSize({ width: 1920, height: 1200 });
    const large = host.getByRole('img', { name: 'Picture for the question' });
    await expect.poll(async () => (await large.boundingBox())!.height).toBeCloseTo(500, 0);
    expect((await large.boundingBox())!.width).toBeCloseTo(800, 0);
    await host.setViewportSize({ width: 1280, height: 720 });
    // So on a player's computer, where the picture takes the height that is left, with no scrolling.
    await phone.setViewportSize({ width: 1920, height: 1200 });
    const theirs = phone.getByRole('img', { name: 'Picture for the question' });
    await expect.poll(async () => (await theirs.boundingBox())!.height).toBeCloseTo(500, 0);
    await expect(phone.locator(phoneOptions).last()).toBeInViewport({ ratio: 1 });
    await phone.setViewportSize({ width: 390, height: 750 });

    await advance('QUESTION_OPEN', 1);
    await advance('QUESTION_CLOSED', 1);
    await advance('LEADERBOARD', 1);

    await expect(phone.locator(phoneOptions)).toHaveCount(4);
    expect(fetched).not.toContain(`/media/${tune}`);
    // The host's page was loaded with no press on it, so the browser may refuse to start the sound.
    const hostPlay = host.locator('app-media-player button');
    await expect(hostPlay).toBeVisible();
    if ((await hostPlay.innerText()).includes('Play sound')) {
      await hostPlay.click();
    }
    await expect.poll(() => at(host)).toBeGreaterThan(0);
    await expect(hostPlay).toContainText('Pause');
    await hostPlay.click();
    await expect(hostPlay).toContainText('Play sound');
    expect(await hidden(host)).toBeLessThanOrEqual(0);

    const phonePlay = phone.getByRole('button', { name: 'Play sound' });
    const answers = await boxes(phone, phoneOptions);
    // A sound that cannot be had says so, and no answer moves.
    await phone.route(`**/media/${tune}`, (route) => route.fulfill({ status: 404 }));
    await phonePlay.tap();
    await expect(phone.getByRole('status').getByText('cannot be played')).toBeAttached();
    expect(await boxes(phone, phoneOptions)).toEqual(answers);
    await phone.unroute(`**/media/${tune}`);
    await phone.getByRole('button', { name: 'Try again' }).tap();
    await expect.poll(() => at(phone)).toBeGreaterThan(0);
    expect(fetched).toContain(`/media/${tune}`);
    expect(await boxes(phone, phoneOptions)).toEqual(answers);

    await hostPlay.click();
    await host.evaluate(() => {
      (window as unknown as { heard: HTMLAudioElement }).heard = document.querySelector('audio')!;
    });
    await advance('QUESTION_OPEN', 2);
    // It goes on while the right answer is shown, and stops when the game goes on from there.
    await expect(host.getByText('Correct answer')).toBeVisible();
    expect(await host.evaluate(() => document.querySelector('audio')!.paused)).toBe(false);
    await advance('QUESTION_CLOSED', 2);
    await expect(host.locator('audio')).toHaveCount(0);
    expect(
      await host.evaluate(() => (window as unknown as { heard: HTMLAudioElement }).heard.paused),
    ).toBe(true);
    await context.close();
    await phone.context().close();
  } finally {
    const quiz = await (await request.get(`/api/quizzes/${id}`)).json();
    await request.delete(`/api/quizzes/${id}?version=${quiz.version}`);
    for (const file of files) await remove(request, base, file);
  }
});

/** A type with two pictures, made as a host makes one. It cannot be removed, only hidden. */
const TWO_PICTURES = {
  name: 'E2E two pictures',
  content: [{ block: 'text' }, { block: 'media' }, { block: 'media' }],
  input: {
    block: 'choice',
    multiple: false,
    options: [
      { id: 'a', text: 'E2E the first' },
      { id: 'b', text: 'E2E the second' },
    ],
  },
};

test('a question with two pictures shows them side by side', async ({
  browser,
  asHost,
  request,
  baseURL,
}) => {
  const base = baseURL!;
  await request.get('/api/account');
  const { cookies } = await request.storageState();
  const headers = { 'X-XSRF-TOKEN': cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value };
  const type = await request.post('/api/question-types', { data: TWO_PICTURES, headers });
  expect([200, 201], await type.text()).toContain(type.status());
  const typeId: string = (await type.json()).id;
  if (type.status() === 201) {
    await request.patch(`/api/question-types/${typeId}`, { data: { hidden: true }, headers });
  }
  const files: string[] = [];
  const created = await request.post('/api/quizzes', { data: { title: `E2E ${randomUUID()}` } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  try {
    for (const size of [800, 801]) {
      const response = await upload(request, base, png(size, 600));
      expect(response.status(), await response.text()).toBe(201);
      files.push((await response.json()).file);
    }
    const added = await request.post(`/api/quizzes/${id}/questions?version=1`, {
      data: {
        id: randomUUID(),
        typeId,
        timeLimitSeconds: 60,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        content: [{ text: 'Which is older?' }, { file: files[0] }, { file: files[1] }],
        input: {},
        scoring: { correct: ['a'] },
      },
    });
    expect(added.status(), await added.text()).toBe(201);
    const game = await request.post('/api/games', { data: { quizId: id } });
    const { pin, token } = await game.json();

    const context = await browser.newContext({ viewport: { width: 1366, height: 625 } });
    await asHost(context);
    const host = await context.newPage();
    await host.addInitScript(
      ([key, value]) => localStorage.setItem(key, value),
      [`sunquizzed.token.host.${pin}`, token],
    );
    await host.goto(`/host/${pin}`);
    const phone = await (
      await browser.newContext({ viewport: { width: 390, height: 750 }, hasTouch: true })
    ).newPage();
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill('Anna');
    await phone.getByRole('button', { name: 'Join' }).click();
    await expect(phone.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
    const advanced = await request.post(`/api/games/${pin}/advance`, {
      headers: { 'Game-Token': token },
      data: { state: 'LOBBY', questionNumber: 0 },
    });
    expect(advanced.status(), await advanced.text()).toBe(204);

    /** Both whole, beside each other, and above the first option. */
    const sideBySide = async (page: Page, option: string) => {
      const pictures = page.getByRole('img', { name: 'Picture for the question' });
      await expect(pictures).toHaveCount(2);
      for (const picture of await pictures.all()) {
        await expect(picture).toHaveJSProperty('complete', true);
      }
      await expect
        .poll(async () => {
          const [first, second] = await boxes(page, 'app-question-media img');
          const answers = await page.locator(option).first().boundingBox();
          return (
            first!.height > 80 &&
            Math.abs(first!.y - second!.y) < 2 &&
            first!.x + first!.width <= second!.x &&
            first!.y + first!.height <= answers!.y
          );
        })
        .toBe(true);
    };
    await sideBySide(host, 'app-choice-board li');
    expect(await hidden(host)).toBeLessThanOrEqual(0);
    await host.setViewportSize({ width: 1920, height: 1200 });
    await sideBySide(host, 'app-choice-board li');
    expect(await hidden(host)).toBeLessThanOrEqual(0);
    await sideBySide(phone, 'button.answer');
    await expect(phone.locator('button.answer').last()).toBeInViewport({ ratio: 1 });
    await phone.setViewportSize({ width: 1920, height: 1200 });
    await sideBySide(phone, 'button.answer');
    await expect(phone.locator('button.answer').last()).toBeInViewport({ ratio: 1 });
    await context.close();
    await phone.context().close();
  } finally {
    const quiz = await (await request.get(`/api/quizzes/${id}`)).json();
    await request.delete(`/api/quizzes/${id}?version=${quiz.version}`);
    for (const file of files) await remove(request, base, file);
  }
});
