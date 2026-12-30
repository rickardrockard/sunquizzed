import { randomUUID } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';
import { test } from '../host';

/** The bar that fills while a question is read, before its options appear. */

const PICK_ONE = '5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25';
const READING_SECONDS = 8;

let quiz: string;

test.beforeEach(async ({ request }) => {
  const title = `E2E Reading ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = (await created.json()).id;
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const added = await request.post(`/api/quizzes/${quiz}/questions?version=${version}`, {
    data: {
      id: randomUUID(),
      typeId: PICK_ONE,
      timeLimitSeconds: 30,
      readingTimeSeconds: READING_SECONDS,
      maxPoints: 1000,
      content: [{ text: 'Where is Oslo?' }],
      input: {
        options: [
          { id: 'a', text: 'Norway' },
          { id: 'b', text: 'Sweden' },
        ],
      },
      scoring: { correct: ['a'] },
    },
  });
  expect(added.status()).toBe(201);
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

const bar = (page: Page) => page.locator('app-answers-coming app-timeline');

/** How much of the bar is filled, from 0 to 1, as it is drawn. */
const filled = (page: Page) =>
  bar(page).evaluate((track) => {
    const fill = track.firstElementChild!;
    const style = getComputedStyle(track);
    const room =
      track.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return fill.getBoundingClientRect().width / room;
  });

async function open(
  browser: Browser,
  pin: string,
  role: 'host' | 'player',
  token: string,
  options: Parameters<Browser['newContext']>[0],
) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  // A device whose clock is an hour ahead.
  await page.addInitScript(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 3_600_000;
  });
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [`sunquizzed.token.${role}.${pin}`, token],
  );
  await page.goto(role === 'host' ? `/host/${pin}` : `/play/${pin}`);
  return { context, page };
}

test('fills while the question is read, and stands where it should after a reload', async ({
  browser,
  request,
}) => {
  const game = await (await request.post('/api/games', { data: { quizId: quiz } })).json();
  const { pin, token } = game;
  const player = await (
    await request.post(`/api/games/${pin}/players`, {
      data: { joinId: randomUUID(), nickname: 'Anna' },
    })
  ).json();
  const phone = await open(browser, pin, 'player', player.token, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const still = await open(browser, pin, 'player', player.token, {
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  await expect(phone.page.getByRole('heading', { name: 'You’re in!' })).toBeVisible();
  await expect(still.page.getByRole('heading', { name: 'You’re in!' })).toBeVisible();

  const started = Date.now();
  const advanced = await request.post(`/api/games/${pin}/advance`, {
    data: { state: 'LOBBY', questionNumber: 0 },
    headers: { 'Game-Token': token },
  });
  expect(advanced.status()).toBe(204);
  const elapsed = () => (Date.now() - started) / (READING_SECONDS * 1000);
  /** The bar shows the time that has passed, give or take what it takes to look. */
  const expectInStep = async (page: Page) => {
    const before = elapsed();
    const share = await filled(page);
    expect(share).toBeGreaterThan(before - 0.15);
    expect(share).toBeLessThan(elapsed() + 0.05);
  };

  await expect(bar(phone.page)).toBeVisible();
  await expectInStep(phone.page);
  // Smaller than the line of the clock, which has its room above, unseen.
  const track = (await bar(phone.page).boundingBox())!;
  const clock = (await phone.page.locator('.top app-timeline').boundingBox())!;
  expect(track.width).toBeLessThan(clock.width * 0.8);
  await expect.poll(() => filled(phone.page)).toBeGreaterThan(0.25);
  await expectInStep(phone.page);
  // With reduced motion, in quarters.
  const quarters = (await filled(still.page)) * 4;
  expect(Math.abs(quarters - Math.round(quarters))).toBeLessThan(0.05);
  await expect(still.page.getByText('You can answer soon…')).toBeVisible();

  // A reload, and a host's screen that is opened late.
  await phone.page.reload();
  await expect(bar(phone.page)).toBeVisible();
  await expectInStep(phone.page);
  const host = await open(browser, pin, 'host', token, {
    viewport: { width: 1280, height: 720 },
  });
  await expect(bar(host.page)).toBeVisible();
  await expectInStep(host.page);

  // Nearly full when the options take its place.
  await phone.page.evaluate(() => {
    new MutationObserver((_, observer) => {
      if (document.querySelector('button.answer')) {
        observer.disconnect();
        return;
      }
      const fill = document.querySelector<HTMLElement>('app-answers-coming app-timeline span');
      const track = fill!.parentElement!;
      const padding = 2 * parseFloat(getComputedStyle(track).paddingLeft);
      document.body.dataset['last'] = String(fill!.offsetWidth / (track.clientWidth - padding));
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ['style'],
    });
  });
  await expect(phone.page.getByRole('button', { name: /Norway/ })).toBeVisible({
    timeout: READING_SECONDS * 1000,
  });
  expect(Number(await phone.page.locator('body').getAttribute('data-last'))).toBeGreaterThan(0.9);
  await expect(bar(phone.page)).toHaveCount(0);

  for (const { context } of [phone, still, host]) {
    await context.close();
  }
});
