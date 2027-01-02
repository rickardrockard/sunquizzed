import { randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { test } from '../host';

// Boards to drag on, on the big screen: one without flags has one size of text, and six pairs with
// flags, whose names come once closed, are all on the screen (M19-03).

const text = (id: string, words: string) => ({ id, block: 'text', text: words });
const row = (id: string, ...blocks: object[]) => [{ id, blocks }];
const ids = (prefix: string) => Array.from({ length: 6 }, (_, i) => prefix + i);
const words = ['Ett', 'Två', 'Tre', 'Fyra', 'Fem', 'Sex'];
// Long names.
const countries = ['VC', 'BA', 'CF', 'ST', 'AG', 'AE', 'DO', 'PG', 'KN', 'TT', 'GQ', 'MH'];

type Flags = { country: string; file: string; width: number; height: number }[];

function boards(flags: Flags) {
  const flag = (id: string, country: string) => {
    const { file, width, height } = flags.find((each) => each.country === country)!;
    return { id, block: 'media', kind: 'flag', file, width, height };
  };
  const side = (prefix: string, from: number | null) =>
    ids(prefix).map((id, i) =>
      from === null ? text(id, words[i]) : flag(id, countries[from + i]),
    );
  const pairs = (things: number | null, places: number | null) => ({
    rows: [
      row('top', text('q', 'Vad hör ihop?')),
      row('r1', ...side('a', things)),
      row('r2', ...side('b', places)),
    ],
    asks: [
      {
        id: 'k',
        do: 'drag',
        blocks: ids('a'),
        to: ids('b'),
        right: Object.fromEntries(ids('a').map((id, i) => [id, `b${i}`])),
      },
    ],
  });
  return {
    'words to words': pairs(null, null),
    'flags to words': pairs(0, null),
    'words to flags': pairs(null, 0),
    'flags to flags': pairs(0, 6),
  };
}

test('boards on the big screen keep their text, and six pairs of flags fit', async ({
  request,
  page,
}) => {
  test.setTimeout(90_000);
  const { flags } = (await (await request.get('/api/flags')).json()) as { flags: Flags };
  const title = `E2E Flag boards ${randomUUID()}`;
  const created = await (await request.post('/api/quizzes', { data: { title } })).json();
  const made = Object.entries(boards(flags));
  try {
    for (const [index, [name, design]] of made.entries()) {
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
      expect(added.status(), `${name}: ${await added.text()}`).toBe(201);
    }
    const game = await (await request.post('/api/games', { data: { quizId: created.id } })).json();
    const advance = async (state: string, questionNumber: number) => {
      const response = await request.post(`/api/games/${game.pin}/advance`, {
        headers: { 'Game-Token': game.token },
        data: { state, questionNumber },
      });
      expect(response.status(), await response.text()).toBe(204);
    };
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`/host/${game.pin}`);
    const joined = await request.post(`/api/games/${game.pin}/players`, {
      data: { joinId: randomUUID(), nickname: 'Anna' },
    });
    expect(joined.status()).toBe(201);
    await advance('LOBBY', 0);

    const view = page.locator('app-design-view .d');
    const size = (selector: string) =>
      view
        .locator(selector)
        .first()
        .evaluate((element) => getComputedStyle(element).fontSize);
    for (const [index, [name]] of made.entries()) {
      await test.step(name, async () => {
        await expect(view.locator('.pool .thing')).toHaveCount(6);
        if (name === 'words to words') {
          // What is placed keeps the size that it had while it waited.
          expect(await size('.goal .name')).toBe(await size('.pool .thing'));
        }
        await advance('QUESTION_OPEN', index + 1);
        await expect(view.locator('.pool')).toHaveCount(0);
        await expect(view.locator('.goal .slot .thing')).toHaveCount(6);
        await expect
          .poll(() =>
            view
              .locator('img')
              .evaluateAll((images: HTMLImageElement[]) => images.every((i) => i.complete)),
          )
          .toBe(true);
        const outside = await view.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return [...element.querySelectorAll('.goal .name, .goal .slot, .goal .thing')].filter(
            (each) => each.getBoundingClientRect().bottom > Math.min(box.bottom, innerHeight) + 0.5,
          ).length;
        });
        expect(outside, `${name}: below the screen`).toBe(0);
        expect(
          await view.evaluate((element) => element.scrollHeight - element.clientHeight),
          `${name}: to scroll`,
        ).toBeLessThanOrEqual(1);
        await advance('QUESTION_CLOSED', index + 1);
        if (index + 1 < made.length) {
          await advance('LEADERBOARD', index + 1);
        }
      });
    }
  } finally {
    const { version } = await (await request.get(`/api/quizzes/${created.id}`)).json();
    await request.delete(`/api/quizzes/${created.id}?version=${version}`);
  }
});
