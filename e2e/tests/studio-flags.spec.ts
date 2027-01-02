import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { join } from '../live-game';
import { test } from '../host';

// A host makes a question with flags in the studio, looked at and answered with, and plays it:
// live, by a shared link and in practice. Until the question is closed nothing that a player's page
// holds or has fetched tells which countries the flags are of.

// Names that no text of the app has. The second is typed in Swedish in the English studio.
const COUNTRIES = { shown: 'Bhutan', right: 'Cyprus', other: 'Kiribati' };
const NAMES = /Bhutan|Cyprus|Cypern|Kiribati/;
const CODES = /"(BT|CY|KI)"|"country"\s*:/;

let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Flags ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  quiz = { id: (await created.json()).id, title };
});

test.afterEach(async ({ request }) => {
  const { shares } = await (await request.get('/api/shares')).json();
  for (const { id, quizId } of shares as { id: string; quizId: string }[]) {
    if (quizId === quiz.id) await request.delete(`/api/shares/${id}`);
  }
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

/** Everything that a page is sent from now on, and what it asks for. */
function watch(page: Page) {
  const seen = { urls: [] as string[], bodies: [] as Promise<string>[] };
  page.on('request', (request) => seen.urls.push(new URL(request.url()).pathname));
  page.on('response', (response) => {
    if (!/^(image|font)\//.test(response.headers()['content-type'] ?? '')) {
      seen.bodies.push(response.text().catch(() => ''));
    }
  });
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => seen.bodies.push(Promise.resolve(`${payload}`))),
  );
  return {
    flags: () => new Set(seen.urls.filter((url) => url.endsWith('.webp'))),
    async tellsNothing() {
      const all = [await page.content(), ...(await Promise.all(seen.bodies))];
      expect(all.length).toBeGreaterThan(1);
      for (const text of all) {
        expect(text).not.toMatch(NAMES);
        expect(text).not.toMatch(CODES);
      }
      expect(seen.urls.filter((url) => /\/api\/(flags|map)/.test(url))).toEqual([]);
    },
  };
}

const PHONE = { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true };

test('flags are added in the studio, played, and tell no country early', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(90_000);
  await page.goto(`/quizzes/${quiz.id}/studio/new`);
  await page.getByRole('button', { name: /^Empty question/ }).click();
  const area = (n: number) => page.getByRole('region', { name: `Area ${n}`, exact: true });
  const addFlag = async (n: number) => {
    await area(n)
      .getByRole('button', { name: /^(Add|Other)$/ })
      .click();
    await page.getByRole('menuitem', { name: /^Flag/ }).click();
  };
  const pick = async (label: string, typed: string, name: string) => {
    const field = page.getByRole('textbox', { name: label, exact: true });
    await field.fill(typed);
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await expect(field).toHaveValue(name);
  };

  await test.step('a flag to look at, and two to answer with', async () => {
    await area(1)
      .getByRole('button', { name: /^(Add|Other)$/ })
      .click();
    await page.getByRole('menuitem', { name: /^Text/ }).click();
    await area(1).getByRole('textbox').fill('Which flag below has the most colours?');
    await addFlag(1);
    await pick('Flag', 'bhu', COUNTRIES.shown);
    await page.getByRole('button', { name: 'Area below' }).click();
    await addFlag(2);
    await area(2).getByRole('switch', { name: 'Players answer here' }).check();
    // By the Swedish name, with the keyboard.
    const first = page.getByRole('textbox', { name: 'Flag, answer A' });
    await first.fill('cyper');
    await first.press('Enter');
    await expect(first).toHaveValue(COUNTRIES.right);
    // One more answer among flags is a flag.
    await area(2).getByRole('button', { name: 'Answer', exact: true }).click();
    await pick('Flag, answer B', 'kiri', COUNTRIES.other);
    await page.getByRole('button', { name: 'Right: answer A', exact: true }).click();
  });

  await test.step('saved, and flags when opened again', async () => {
    await page.getByRole('button', { name: 'Save question' }).click();
    await page.getByRole('dialog').getByRole('link', { name: 'Back to the quiz' }).click();
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await expect(page.getByRole('textbox', { name: 'Flag, answer B' })).toHaveValue(
      COUNTRIES.other,
    );
    await expect(page.getByRole('textbox', { name: 'Flag', exact: true })).toHaveValue(
      COUNTRIES.shown,
    );
    const { questions } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
    const flags = questions[0].design.rows
      .flat()
      .flatMap((each: { blocks: { kind?: string }[] }) => each.blocks)
      .filter((block: { kind?: string }) => block.kind === 'flag');
    expect(flags).toHaveLength(3);
    await page.goto(`/quizzes/${quiz.id}`);
  });

  await test.step('in a live game', async () => {
    await page.getByRole('button', { name: 'Start game', exact: true }).click();
    await expect(page).toHaveURL(/\/host\/\d{6}$/);
    const pin = new URL(page.url()).pathname.split('/').pop()!;
    // The big screen, opened anew so that all it fetches is seen.
    const screen = await page.context().newPage();
    const onScreen = watch(screen);
    await screen.goto(`/host/${pin}`);
    await page.close();
    const context = await browser.newContext(PHONE);
    const phone = await context.newPage();
    const onPhone = watch(phone);
    await phone.goto(`/play/${pin}`);
    await phone.getByLabel('Nickname').fill('Anna');
    await phone.getByRole('button', { name: 'Join', exact: true }).click();
    // A second player, so that the question stays open after the first has answered.
    await join(request, pin, 'Bo');
    await screen.getByRole('button', { name: 'Start the game' }).click();

    // While it is read only the flag that is looked at has been fetched.
    await expect(phone.getByRole('img', { name: 'Flag', exact: true })).toHaveCount(1);
    await expect(screen.getByRole('img', { name: 'Flag', exact: true })).toHaveCount(1);
    expect(onPhone.flags().size).toBe(1);
    expect(onScreen.flags().size).toBe(1);
    const cards = () =>
      phone
        .locator('app-design-view .dc')
        .evaluateAll((all) => all.map((card) => JSON.stringify(card.getBoundingClientRect())));
    const whileRead = await cards();
    const answers = phone.locator('app-design-view').getByRole('button', { name: /Flag/ });
    await expect(answers).toHaveCount(2, { timeout: 10_000 });
    await expect.poll(() => onPhone.flags().size).toBe(3);
    // Nothing moves when they appear.
    expect(await cards()).toEqual(whileRead);
    const box = await answers.first().boundingBox();
    expect((await answers.last().boundingBox())!.height).toBe(box!.height);
    await onPhone.tellsNothing();
    await onScreen.tellsNothing();

    await phone.waitForTimeout(500);
    await answers.first().click();
    await expect(phone.getByText('Your answer has arrived.')).toBeVisible();
    await screen.getByRole('button', { name: 'End question now' }).click({ delay: 900 });
    for (const shown of [phone, screen]) {
      for (const name of Object.values(COUNTRIES)) {
        await expect(shown.getByRole('img', { name: `Flag: ${name}` })).toBeVisible();
      }
    }
    // The letter of each answer is seen: no flag lies over it.
    for (const mark of await screen.locator('app-design-view .dc app-answer-mark').all()) {
      const onTop = await mark.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      });
      expect(onTop).toBe(true);
    }
    await context.close();
    await screen.close();
  });

  const host = await browser.newContext({ ...PHONE });
  await test.step('by a shared link', async () => {
    const owner = await browser.newContext();
    await owner.addCookies((await request.storageState()).cookies);
    const shares = await owner.newPage();
    await shares.goto('/quizzes');
    await shares.getByRole('button', { name: `Share ${quiz.title} by link` }).click();
    await shares.getByRole('button', { name: 'Make a link' }).click();
    const link = (await shares.locator('li[data-share] .link').textContent())!.trim();
    await owner.close();
    const guest = await host.newPage();
    const onGuest = watch(guest);
    await guest.goto(new URL(link).pathname);
    await guest.getByLabel('Nickname').fill('Cleo');
    await guest.getByRole('button', { name: 'Start', exact: true }).click();
    const answers = guest.locator('app-design-view').getByRole('button', { name: /Flag/ });
    await expect(answers).toHaveCount(2, { timeout: 10_000 });
    await expect.poll(() => onGuest.flags().size).toBe(3);
    await onGuest.tellsNothing();
  });

  await test.step('in practice', async () => {
    await host.addCookies((await request.storageState()).cookies);
    const player = await host.newPage();
    const onPlayer = watch(player);
    await player.goto(`/quizzes/${quiz.id}/practice`);
    const answers = player.locator('app-design-view').getByRole('button', { name: /Flag/ });
    await expect(answers).toHaveCount(2);
    await expect.poll(() => onPlayer.flags().size).toBe(3);
    // Practice is the owner's own: the quiz that it is made from is not a player's secret, but
    // what the page has been sent for the question must still not say it.
    await onPlayer.tellsNothing();
  });
  await host.close();
});
