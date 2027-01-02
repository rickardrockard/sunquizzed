import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { join } from '../live-game';
import { test } from '../host';
import { brokenWords } from '../words';
import { send, sendButton } from '../answer';

// A host makes a question with flags in the studio, looked at and answered with, and plays it:
// live, by a shared link and in practice. Until the question is closed nothing that a player's page
// holds or has fetched tells which countries the flags are of.

// Names that no text of the app has. The second is typed in Swedish in the English studio.
const COUNTRIES = { shown: 'Bhutan', right: 'Cyprus', other: 'Kiribati' };
const NAMES = /Bhutan|Cyprus|Cypern|Kiribati/;
const CODES = /"(BT|CY|KI)"|"country"\s*:/;
// The app's own code has the names of all countries, which says nothing of any flag. The one script
// with that list may therefore name them: it is told by a country that no quiz here has.
const ALL_COUNTRIES = 'Saint Vincent och Grenadinerna';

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
  const lists: Promise<string>[] = [];
  page.on('request', (request) => seen.urls.push(new URL(request.url()).pathname));
  page.on('response', (response) => {
    const type = response.headers()['content-type'] ?? '';
    if (!/^(image|font)\//.test(type)) {
      const body = response.text().catch(() => '');
      seen.bodies.push(body);
      if (type.includes('javascript')) {
        lists.push(body.then((text) => (text.includes(ALL_COUNTRIES) ? text : '')));
      }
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
      const appsList = new Set(await Promise.all(lists));
      for (const text of all) {
        if (!appsList.has(text) || !text) {
          expect(text).not.toMatch(NAMES);
        }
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
    // What says that it is not sent lies over no flag either.
    await expect(phone.getByText('Not sent')).toBeVisible();
    expect(await covered(phone)).toEqual([]);
    await send(phone);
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

/** Where the cards and their flags are on the page, shown or not yet. */
const places = (page: Page) =>
  page.locator('app-design-view .dc .d-picture').evaluateAll((pictures) =>
    pictures.map((picture) => {
      const of = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x + scrollX, y + scrollY, width, height].map(Math.round).join(' ');
      };
      return `${of(picture.closest('.dc')!)} | ${of(picture)}`;
    }),
  );

/**
 * What lies over a flag, of all that a card is marked with; what a card says outside of itself; and
 * a flag too small to tell.
 */
const covered = (page: Page) =>
  page.locator('app-design-view .dc:has(img)').evaluateAll((cards) =>
    cards.flatMap((card) => {
      const flag = card.querySelector('img')!.getBoundingClientRect();
      const found = [...card.querySelectorAll('app-answer-mark, .d-box, .d-badge')]
        .filter((mark) => {
          const { left, right, top, bottom } = mark.getBoundingClientRect();
          return (
            left < flag.right - 0.5 &&
            right > flag.left + 0.5 &&
            top < flag.bottom - 0.5 &&
            bottom > flag.top + 0.5
          );
        })
        .map((mark) => `${mark.tagName} ${mark.textContent!.trim()}`);
      const own = card.getBoundingClientRect();
      const outside = [...card.querySelectorAll('.d-badge')]
        .filter((badge) => {
          const { left, right, bottom } = badge.getBoundingClientRect();
          return left < own.left - 0.5 || right > own.right + 0.5 || bottom > own.bottom + 0.5;
        })
        .map((badge) => `outside: ${badge.textContent!.trim()}`);
      const small = flag.height < 30 ? [`flag ${flag.height} high`] : [];
      return [...found, ...outside, ...small];
    }),
  );

test('nothing lies over a flag to answer with, and nothing moves', async ({
  browser,
  request,
  asHost,
}) => {
  test.setTimeout(90_000);
  const { flags } = await (await request.get('/api/flags')).json();
  const flag = (id: string, country: string) => ({
    id,
    block: 'media',
    kind: 'flag',
    file: (flags as { country: string; file: string }[]).find((each) => each.country === country)!
      .file,
  });
  const text = (id: string, written: string) => ({ id, block: 'text', text: written });
  const area = (id: string, ...blocks: unknown[]) => ({ id, blocks });
  // These are told apart in a corner.
  const all = [flag('au', 'AU'), flag('nz', 'NZ'), flag('us', 'US'), flag('cn', 'CN')];
  const ids = ['au', 'nz', 'us', 'cn'];
  const asked = area('a1', text('q', 'Which is it?'));
  const ask = { id: 'k1', do: 'click', blocks: ids, pick: 'one', right: ['au'] };
  const designs = [
    // Four beside each other.
    { rows: [[asked], [area('a2', ...all)]], asks: [ask] },
    // Several answers, each with a box.
    {
      rows: [[asked], [area('a2', ...all)]],
      asks: [{ ...ask, pick: 'many', right: ['au', 'nz'] }],
    },
    // Among several groups.
    {
      rows: [
        [asked],
        [area('a2', text('y', 'Yes'), text('n', 'No'))],
        [area('a3', text('w', 'And which is this?'))],
        [area('a4', ...all)],
      ],
      asks: [{ id: 'k2', do: 'click', blocks: ['y', 'n'], pick: 'one', right: ['y'] }, ask],
    },
  ];
  let version = 1;
  for (const design of designs) {
    const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 90,
        readingTimeSeconds: 3,
        maxPoints: 1000,
        design,
      },
    });
    expect(added.status(), await added.text()).toBe(201);
    ({ version } = await added.json());
  }
  const game = await (await request.post('/api/games', { data: { quizId: quiz.id } })).json();
  const screenContext = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    locale: 'en-US',
  });
  await asHost(screenContext);
  const screen = await screenContext.newPage();
  await screen.goto(`/host/${game.pin}`);
  const phones: Page[] = [];
  for (const [width, nickname] of [
    [320, 'Anna'],
    [360, 'Bo'],
  ] as const) {
    const context = await browser.newContext({
      ...PHONE,
      viewport: { width, height: 640 },
      locale: 'en-US',
    });
    const phone = await context.newPage();
    await phone.goto(`/play/${game.pin}`);
    await phone.getByLabel('Nickname').fill(nickname);
    await phone.getByRole('button', { name: 'Join', exact: true }).click();
    phones.push(phone);
  }
  const pages = [screen, ...phones];
  await screen.getByRole('button', { name: 'Start the game' }).click();

  for (const [number, design] of designs.entries()) {
    await test.step(`question ${number + 1}`, async () => {
      const read: string[][] = [];
      for (const page of pages) {
        await expect(page.getByText('Which is it?')).toBeVisible();
        await expect(page.locator('app-design-view .d-space')).toHaveCount(4);
        read.push(await places(page));
      }
      for (const [at, page] of pages.entries()) {
        await expect(page.locator('app-design-view .dc img')).toHaveCount(4);
        await expect(page.locator('app-design-view .dc img').first()).toBeVisible();
        expect(await places(page)).toEqual(read[at]);
        expect(await covered(page)).toEqual([]);
      }
      const open = await places(screen);
      for (const phone of phones) {
        const answers = phone.locator('app-design-view').getByRole('button');
        const button = sendButton(phone);
        const press = async (at: number) => {
          if ((await answers.nth(at).getAttribute('aria-pressed')) !== 'true') {
            await answers.nth(at).click({ timeout: 1000 });
          }
        };
        const closed = phone.getByText(/Correct answer/).first();
        // What has just appeared takes no press for a moment: until the answer has been sent.
        await expect(async () => {
          if (design.asks.length > 1) {
            await press(0);
            await press(3);
          } else {
            await press(design.asks[0].pick === 'many' ? 0 : 1);
          }
          expect(await covered(phone)).toEqual([]);
          await button.click({ timeout: 1000 });
          await expect(phone.locator('.banner.good').or(closed).first()).toBeVisible({
            timeout: 1000,
          });
        }).toPass({ timeout: 15_000 });
      }
      for (const page of pages) {
        await expect(page.getByText(/Correct answer/).first()).toBeVisible();
        await expect(page.locator('app-design-view .dc img')).toHaveCount(4);
        expect(await covered(page)).toEqual([]);
      }
      expect(await places(screen)).toEqual(open);
      if (number < designs.length - 1) {
        await screen.getByRole('button', { name: 'Show the leaderboard' }).click();
        await screen.getByRole('button', { name: 'Next question' }).click();
      }
    });
  }
  await Promise.all(pages.map((page) => page.context().close()));
});

test('in the studio a flag’s suggestions and its field can be read at every width', async ({
  browser,
  request,
  asHost,
}) => {
  test.setTimeout(90_000);
  const { flags } = await (await request.get('/api/flags')).json();
  const blocks = ['DO', 'VC', 'GB', 'SE'].map((country) => ({
    id: country.toLowerCase(),
    block: 'media',
    kind: 'flag',
    file: (flags as { country: string; file: string }[]).find((each) => each.country === country)!
      .file,
  }));
  const ids = blocks.map(({ id }) => id);
  const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=1`, {
    data: {
      id: randomUUID(),
      timeLimitSeconds: 30,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      design: {
        rows: [[{ id: 'a', blocks }]],
        asks: [{ id: 'k', do: 'click', blocks: ids, pick: 'one', right: ['do'] }],
      },
    },
  });
  expect(added.status()).toBe(201);
  const { questions } = await added.json();

  for (const [locale, usual, long] of [
    ['sv-SE', 'Storbritannien', ['Dominikanska republiken', 'Saint Vincent och Grenadinerna']],
    ['en-US', 'United Kingdom', ['Dominican Republic', 'Saint Vincent and the Grenadines']],
  ] as const) {
    const context = await browser.newContext({ locale });
    await asHost(context);
    const page = await context.newPage();
    await page.goto(`/quizzes/${quiz.id}/studio/${questions[0].id}`);
    const field = page.locator('app-studio-flag input').nth(2);
    await expect(field).toHaveValue(usual);
    for (const width of [320, 360, 1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: width < 500 ? 640 : 800 });
      const where = `${locale} at ${width}`;
      expect(
        await field.evaluate((input) => input.scrollWidth - input.clientWidth),
        where,
      ).toBeLessThanOrEqual(0);
      // Nothing of a flag's row is pushed out of its block.
      const out = await page.locator('.block.flagged').evaluateAll((all) =>
        all.flatMap((block) => {
          const { left, right } = block.getBoundingClientRect();
          return [...block.querySelectorAll('input, button, img, app-answer-mark')]
            .filter((part) => {
              const box = part.getBoundingClientRect();
              return box.width > 0 && (box.left < left - 0.5 || box.right > right + 0.5);
            })
            .map((part) => part.outerHTML.slice(0, 80));
        }),
      );
      expect(out, where).toEqual([]);
      for (const name of long) {
        await field.fill(name === long[0] ? 'domin' : 'saint v');
        const suggestion = page.locator('.d-suggestion').filter({ hasText: name });
        await expect(suggestion, where).toBeVisible();
        expect(await brokenWords(page.locator('.d-suggestion')), where).toEqual([]);
        const box = (await suggestion.boundingBox())!;
        expect(box.x, where).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, where).toBeLessThanOrEqual(width);
        await expect(suggestion.locator('img')).toBeVisible();
      }
      // Leaving the field puts the chosen name back.
      await field.blur();
      await expect(field).toHaveValue(usual);
    }
    await context.close();
  }
});

test('flags in areas side by side show a usual name whole in the studio', async ({
  request,
  page,
}) => {
  const { flags } = await (await request.get('/api/flags')).json();
  const flag = (id: string, country: string) => ({
    id,
    block: 'media',
    kind: 'flag',
    file: (flags as { country: string; file: string }[]).find((each) => each.country === country)!
      .file,
  });
  const text = (id: string, written: string) => ({ id, block: 'text', text: written });
  const area = (id: string, ...blocks: unknown[]) => ({ id, blocks });
  // "Match pairs": the countries beside the flags to drag to them. Then a third beside them.
  const things = area('a2', flag('se', 'SE'), flag('dk', 'DK'), flag('gb', 'GB'));
  const goals = area('a1', text('t1', 'Sweden'), text('t2', 'Denmark'), text('t3', 'Britain'));
  const asks = [{ id: 'k', do: 'drag', blocks: ['se', 'dk', 'gb'], to: ['t1', 't2', 't3'], right: { se: 't1', dk: 't2', gb: 't3' } }];
  const designs = [
    { rows: [[goals, things]], asks },
    { rows: [[goals, things, area('a3', flag('no', 'SE'))]], asks },
  ];
  let version = 1;
  const ids: string[] = [];
  for (const design of designs) {
    const id = randomUUID();
    const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=${version}`, {
      data: { id, timeLimitSeconds: 30, readingTimeSeconds: 3, maxPoints: 1000, design },
    });
    expect(added.status(), await added.text()).toBe(201);
    const saved = await added.json();
    version = saved.version;
    ids.push(saved.questions.at(-1).id);
  }

  for (const [at, id] of ids.entries()) {
    await page.goto(`/quizzes/${quiz.id}/studio/${id}`);
    const fields = page.locator('app-studio-flag input');
    await expect(fields).toHaveCount(3 + at);
    await expect(fields.nth(2)).toHaveValue('United Kingdom');
    for (const width of [1024, 1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      const where = `${3 - 1 + at} areas at ${width}`;
      // No field is narrower than its name, nor is anything pushed out of its area.
      expect(
        await fields.evaluateAll((all) =>
          all
            .filter((input) => input.scrollWidth > input.clientWidth)
            .map((input) => `${(input as HTMLInputElement).value} ${input.clientWidth}`),
        ),
        where,
      ).toEqual([]);
      expect(
        await page.locator('app-studio-areas .area').evaluateAll((all) =>
          all.flatMap((each) => {
            const { left, right } = each.getBoundingClientRect();
            return [...each.querySelectorAll('input, button, select, textarea, img')]
              .filter((part) => {
                const box = part.getBoundingClientRect();
                return box.width > 0 && (box.left < left - 0.5 || box.right > right + 0.5);
              })
              .map((part) => part.outerHTML.slice(0, 80));
          }),
        ),
        where,
      ).toEqual([]);
    }
  }
});
