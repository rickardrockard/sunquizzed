import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../host';
import { expectJoined } from '../joined';

// Once a question with flags is closed, each flag has its country's name (M19-03): on the big
// screen and on a phone, in Swedish, with long names. Before that nothing says which it is, and no
// flag moves or changes size as the names come.

// Long names, and one that is short.
const countries = ['VC', 'BA', 'CF', 'ST'] as const;
const names = [
  'Saint Vincent och Grenadinerna',
  'Bosnien och Hercegovina',
  'Centralafrikanska republiken',
  'São Tomé och Príncipe',
];
/** A directory for pictures of each screen, for whoever wants to look. */
const shots = process.env.SHOTS;

const text = (id: string, words: string) => ({ id, block: 'text', text: words });
const row = (id: string, ...blocks: object[]) => [{ id, blocks }];

type Flags = { country: string; file: string; width: number; height: number }[];

function questions(flags: Flags) {
  const flag = (id: string, country: string) => {
    const { file, width, height } = flags.find((each) => each.country === country)!;
    return { id, block: 'media', kind: 'flag', file, width, height };
  };
  const four = (prefix: string) => countries.map((country, i) => flag(`${prefix}${i}`, country));
  const words = (prefix: string) =>
    ['Ett', 'Två', 'Tre', 'Fyra'].map((w, i) => text(prefix + i, w));
  const pairs = (from: string[], to: string[]) =>
    Object.fromEntries(from.map((id, i) => [id, to[i]]));
  const ids = (prefix: string) => countries.map((_, i) => prefix + i);
  const question = (title: string) => row('top', text('q', title));
  return {
    looked: {
      rows: [
        question('Vilket land?'),
        row('a1', flag('f', 'VC')),
        row('a2', text('y', 'Ja'), text('n', 'Nej')),
      ],
      asks: [{ id: 'k', do: 'click', blocks: ['y', 'n'], pick: 'one', right: ['y'] }],
    },
    chosen: {
      rows: [question('Vilken flagga?'), row('a1', ...four('c'))],
      asks: [{ id: 'k', do: 'click', blocks: ids('c'), pick: 'one', right: ['c0'] }],
    },
    pairs: {
      rows: [question('Vad hör ihop?'), row('a1', ...four('b')), row('a2', ...words('w'))],
      asks: [
        {
          id: 'k',
          do: 'drag',
          blocks: ids('b'),
          to: ids('w'),
          right: pairs(ids('b'), ids('w')),
        },
      ],
    },
    pairedWith: {
      rows: [question('Dra till flaggan'), row('a1', ...words('w')), row('a2', ...four('g'))],
      asks: [
        {
          id: 'k',
          do: 'drag',
          blocks: ids('w'),
          to: ids('g'),
          right: pairs(ids('w'), ids('g')),
        },
      ],
    },
    sorted: {
      rows: [
        question('Sortera'),
        row('a1', ...four('s')),
        [
          { id: 'l', blocks: [text('lt', 'Amerika')] },
          { id: 'r', blocks: [text('rt', 'Övriga')] },
        ],
      ],
      asks: [
        {
          id: 'k',
          do: 'drag',
          blocks: ids('s'),
          to: ['l', 'r'],
          right: { s0: 'l', s1: 'r', s2: 'r', s3: 'r' },
        },
      ],
    },
    scale: {
      rows: [
        question('Vilket år?'),
        row('a1', ...four('t')),
        row('a2', { id: 's', block: 'scale', min: 1900, max: 2000, years: true }),
      ],
      asks: [
        {
          id: 'k',
          do: 'place',
          blocks: ids('t'),
          on: 's',
          rule: 'near',
          right: { values: { t0: 1979, t1: 1992, t2: 1960, t3: 1975 }, full: 0, none: 20 },
        },
      ],
    },
    clue: {
      rows: [
        question('Vilket land är det?'),
        row('a1', { ...flag('f', 'VC'), step: 2 }),
        row('a2', text('y', 'Ja'), text('n', 'Nej')),
      ],
      asks: [{ id: 'k', do: 'click', blocks: ['y', 'n'], pick: 'one', right: ['y'] }],
      stepPoints: [500],
    },
  };
}

/** Where each flag of a question stands, and how large it is, on a page that does not scroll. */
const places = (view: Locator) =>
  view.locator('img[src$=".webp"]').evaluateAll((images) =>
    images.map((image) => {
      const { x, y, width, height } = image.getBoundingClientRect();
      return [x + scrollX, y + scrollY, width, height].join(' ');
    }),
  );

/** To within the rounding of a pixel. */
function expectSame(now: string[], before: string[], where: string) {
  expect(now.length, where).toBe(before.length);
  now.forEach((each, i) => {
    const was = before[i].split(' ').map(Number);
    each.split(' ').forEach((value, at) => {
      expect(Math.abs(Number(value) - was[at]), `${where}: ${each}, was ${before[i]}`).toBeLessThan(
        1.5,
      );
    });
  });
}

/** The names that are shown and cut, or lie over a flag. */
const hidden = (view: Locator) =>
  view.locator('.d-country, .country').evaluateAll((all) =>
    all.flatMap((name) => {
      const words = name.textContent!.trim();
      if (!words) {
        return [];
      }
      const range = document.createRange();
      range.selectNodeContents(name);
      const text = range.getBoundingClientRect();
      const found: string[] = [];
      const own = name.getBoundingClientRect();
      // The letters are a little higher than their line.
      const spare = parseFloat(getComputedStyle(name).fontSize) / 4;
      if (
        text.bottom > own.bottom + spare ||
        text.top < own.top - spare ||
        text.right > own.right + 1
      ) {
        found.push(`${words}: out of its room`);
      }
      // What scrolls can be scrolled to; what hides what is over cannot.
      for (let box = name.parentElement; box; box = box.parentElement) {
        if (/hidden|clip/.test(getComputedStyle(box).overflowY)) {
          const room = box.getBoundingClientRect();
          if (text.bottom > room.bottom + 1 || text.right > room.right + 1) {
            found.push(`${words}: cut`);
          }
        }
      }
      for (const image of name.closest('.di, .thing, .goal, li')?.querySelectorAll('img') ?? []) {
        const flag = image.getBoundingClientRect();
        if (
          text.left < flag.right - 1 &&
          text.right > flag.left + 1 &&
          text.top < flag.bottom - 1 &&
          text.bottom > flag.top + 1
        ) {
          found.push(`${words}: over the flag`);
        }
      }
      return found;
    }),
  );

async function expectNamed(view: Locator, expected: string[], where: string) {
  for (const name of expected) {
    const shown = view.locator('.d-country, .country').filter({ hasText: name }).first();
    await expect(shown, `${where}: ${name}`).toBeVisible();
    // A screen reader hears the same, from the flag itself or beside it.
    const heard = await view.evaluate(
      (element, name) =>
        [...element.querySelectorAll('img')].some((image) => image.alt.endsWith(`: ${name}`)) ||
        [...element.querySelectorAll('.visually-hidden')].some((said) =>
          said.textContent!.trim().endsWith(`: ${name}`),
        ),
      name,
    );
    expect(heard, `${where}: ${name} for a screen reader`).toBe(true);
  }
  expect(await hidden(view), where).toEqual([]);
}

async function expectUnnamed(page: Page, where: string) {
  const said = await page.evaluate(() => document.body.innerHTML);
  for (const name of [...names, 'Flagga: ']) {
    expect(said, where).not.toContain(name);
  }
}

async function shot(page: Page, name: string) {
  if (shots) {
    await page.screenshot({ path: `${shots}/${name}.png`, fullPage: name.startsWith('phone') });
  }
}

test('each flag has its country’s name once the question is closed', async ({
  browser,
  request,
  asHost,
}) => {
  test.setTimeout(150_000);
  const { flags } = (await (await request.get('/api/flags')).json()) as { flags: Flags };
  const title = `E2E Flag names ${randomUUID()}`;
  const created = await (await request.post('/api/quizzes', { data: { title } })).json();
  const made = Object.entries(questions(flags));
  try {
    for (const [index, [kind, design]] of made.entries()) {
      const added = await request.post(
        `/api/quizzes/${created.id}/questions?version=${created.version + index}`,
        {
          data: {
            id: randomUUID(),
            timeLimitSeconds: 300,
            readingTimeSeconds: 0,
            maxPoints: 1000,
            design,
          },
        },
      );
      expect(added.status(), `${kind}: ${await added.text()}`).toBe(201);
    }
    const game = await (await request.post('/api/games', { data: { quizId: created.id } })).json();
    const advance = async (state: string, questionNumber: number, step?: number) => {
      const response = await request.post(`/api/games/${game.pin}/advance`, {
        headers: { 'Game-Token': game.token },
        data: { state, questionNumber, step },
      });
      expect(response.status(), await response.text()).toBe(204);
    };

    const screen = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      locale: 'sv-SE',
    });
    await asHost(screen);
    const stage = await screen.newPage();
    await stage.goto(`/host/${game.pin}`);
    const phones: Page[] = [];
    for (const [width, height] of [
      [320, 568],
      [360, 640],
    ]) {
      const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: true,
        isMobile: true,
        locale: 'sv-SE',
      });
      const phone = await context.newPage();
      await phone.goto(`/play/${game.pin}`);
      await phone.getByLabel('Smeknamn').fill(`P${width}`);
      await phone.getByRole('button', { name: 'Gå med', exact: true }).click();
      await expect(phone.getByRole('heading', { level: 1 })).toContainText(`P${width}`);
      phones.push(phone);
    }
    await advance('LOBBY', 0);

    const view = (page: Page) => page.locator('app-design-view');
    const board = stage.locator('app-design-view');
    for (const [index, [kind]] of made.entries()) {
      const number = index + 1;
      const expected = kind === 'looked' || kind === 'clue' ? names.slice(0, 1) : names;
      await test.step(kind, async () => {
        // On a phone, a scale has one flag to take at a time.
        const flagCount = kind === 'scale' ? 1 : expected.length;
        if (kind === 'clue') {
          await expect(board.locator('app-design-soon')).toBeVisible();
          await advance('QUESTION_OPEN', number, 1);
        }
        const open = new Map<Page, string[]>();
        for (const page of [stage, ...phones]) {
          await expect
            .poll(() => view(page).locator('img[src$=".webp"]').count(), { message: kind })
            .toBeGreaterThanOrEqual(flagCount);
          await expect
            .poll(() =>
              view(page)
                .locator('img')
                .evaluateAll((images: HTMLImageElement[]) => images.every((i) => i.complete)),
            )
            .toBe(true);
          await expectUnnamed(page, `${kind}, open`);
          open.set(page, await places(view(page)));
        }
        await shot(stage, `stage-1280-${kind}-1-open`);
        for (const phone of phones) {
          await shot(phone, `phone-${phone.viewportSize()!.width}-${kind}-1-open`);
        }

        await advance('QUESTION_OPEN', number, kind === 'clue' ? 2 : undefined);
        if (shots) {
          await stage.waitForTimeout(1500);
          await shot(stage, `stage-1280-${kind}-2-closed`);
          for (const phone of phones) {
            await shot(phone, `phone-${phone.viewportSize()!.width}-${kind}-2-closed`);
          }
        }
        for (const page of [stage, ...phones]) {
          await expect(view(page).getByText(expected[0]).first()).toBeAttached();
          const width = page.viewportSize()!.width;
          await expectNamed(view(page), expected, `${kind}, ${width}`);
        }
        // A drag and a scale lay their things out anew when they close.
        if (kind === 'looked' || kind === 'chosen' || kind === 'clue') {
          expectSame(await places(board), open.get(stage)!, `${kind}: the flags on the screen`);
          for (const phone of phones) {
            // Above the flags the phone now says how it went; among themselves they stand as before.
            const own = (all: string[]) => {
              const first = Number(all[0].split(' ')[1]);
              return all.map((each) => {
                const [x, y, width, height] = each.split(' ').map(Number);
                return [x, y - first, width, height].join(' ');
              });
            };
            expectSame(
              own(await places(view(phone))),
              own(open.get(phone)!),
              `${kind}: the flags on a phone`,
            );
          }
        }
        await stage.setViewportSize({ width: 1920, height: 1080 });
        await expectNamed(board, expected, `${kind}, 1920`);
        await shot(stage, `stage-1920-${kind}-2-closed`);
        await stage.setViewportSize({ width: 1280, height: 720 });

        await advance('QUESTION_CLOSED', number);
        if (number < made.length) {
          await advance('LEADERBOARD', number);
        }
      });
    }
    for (const page of [stage, ...phones]) {
      await page.context().close();
    }
  } finally {
    const { version } = await (await request.get(`/api/quizzes/${created.id}`)).json();
    await request.delete(`/api/quizzes/${created.id}?version=${version}`);
  }
});
