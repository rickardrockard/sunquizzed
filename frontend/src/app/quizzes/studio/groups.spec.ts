import { vi } from 'vitest';
import {
  answer,
  button,
  close,
  filled,
  open,
  page,
  press,
  render,
  request,
  until,
} from '../../testing/harness';
import texts from '../texts.en.json';

const studio = texts.studio;

const text = (id: string, written: string) => ({ id, block: 'text', text: written });
const area = (id: string, ...blocks: object[]) => ({ id, blocks });
const click = (id: string, blocks: string[], right: string[]) => ({
  id,
  do: 'click',
  blocks,
  pick: 'one',
  right,
});

const question = (design: object) => ({
  id: 'one',
  timeLimitSeconds: 30,
  readingTimeSeconds: 3,
  maxPoints: 500,
  design,
});

/** Which country and which capital, the countries in two columns. */
const TWO = {
  rows: [
    [area('a1', text('t1', 'Which country?'))],
    [
      area('a2', text('no', 'Norway'), text('se', 'Sweden')),
      area('a3', text('dk', 'Denmark'), text('fi', 'Finland')),
    ],
    [area('a4', text('os', 'Oslo'), text('be', 'Bergen'))],
  ],
  asks: [click('k1', ['no', 'se', 'dk', 'fi'], ['no']), click('k2', ['os', 'be'], ['os'])],
};

const quiz = (...questions: object[]) => ({
  id: 'q1',
  title: 'Places',
  version: 7,
  updatedAt: '2027-01-02T10:00:00Z',
  timing: 'speed',
  playback: 'host',
  questions,
});

async function start(url = 'new', ...questions: object[]) {
  await open(`/quizzes/q1/studio/${url}`);
  await until(() => request('GET', '/api/quizzes/q1').flush(quiz(...questions)));
  await answer('GET', '/api/question-types', { questionTypes: [] });
  if (url === 'new') {
    page.querySelector<HTMLButtonElement>('app-studio-starts .card-button')!.click();
    await render();
  }
}

const textareas = () => [
  ...page.querySelectorAll<HTMLTextAreaElement>('app-studio-areas textarea'),
];
async function write(...values: string[]) {
  for (const [i, value] of values.entries()) {
    const field = textareas()[i];
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }
  await render();
}
const areasShown = () => [...page.querySelectorAll<HTMLElement>('app-studio-areas .area')];
const letters = (n: number) =>
  [...areasShown()[n - 1].querySelectorAll('app-answer-mark')].map((m) => m.textContent!.trim());
const todo = () => page.querySelector('.status-line .todo')!.textContent!.replace(/\s+/g, ' ');
const rightIn = (letter: string, number: number) =>
  button(filled(studio.group.rightNamed, { letter, number }));
async function mark(letter: string, number: number) {
  rightIn(letter, number).click();
  await render();
}
const belongs = (n: number) => areasShown()[n - 1].querySelector<HTMLSelectElement>('.group-with')!;
async function choose(n: number, option: number) {
  const select = belongs(n);
  select.value = select.options[option].value;
  select.dispatchEvent(new Event('change'));
  await render();
}
const addGroup = () => page.querySelector<HTMLButtonElement>('.more .group')!;
async function toggleAnswers(n: number) {
  areasShown()[n - 1].querySelector<HTMLInputElement>('.switch input')!.click();
  await render();
}
async function save() {
  await press(studio.save);
  return request('PUT', '/api/quizzes/q1/questions/one?version=7').request.body;
}
const pointLabels = () =>
  [...page.querySelectorAll('.one-ask label .strong')].map((e) => e.textContent!.trim());
const pointFields = () => [...page.querySelectorAll<HTMLInputElement>('.one-ask input')];
async function eachOwnPoints() {
  page.querySelector<HTMLInputElement>('input[value=asks]')!.click();
  await render();
}

afterEach(() => {
  vi.restoreAllMocks();
  close();
});

describe('Several groups of choices in the studio', () => {
  it('adds a group with letters from A, says which area lacks something, and saves two asks', async () => {
    await start();
    await toggleAnswers(1);
    page.querySelector<HTMLButtonElement>('.afoot .same')?.click();
    addGroup().click();
    await render();

    expect(areasShown()).toHaveLength(3);
    expect(document.activeElement).toBe(areasShown()[1].querySelector('textarea'));
    expect(todo()).toContain(filled(studio.todo.group.answers, { number: 1 }));

    page.querySelectorAll<HTMLButtonElement>('app-block-menu .add')[0].click();
    await render();
    page.querySelector<HTMLButtonElement>('[role=menuitem]')!.click();
    await render();
    await write('Norway');
    page.querySelectorAll<HTMLButtonElement>('app-block-menu .add')[0].click();
    await render();
    page.querySelector<HTMLButtonElement>('[role=menuitem]')!.click();
    await render();
    await write('Norway', 'Sweden', 'Which capital?', 'Oslo', 'Bergen');

    expect(letters(1)).toEqual(['A', 'B']);
    expect(letters(3)).toEqual(['A', 'B']);
    expect(page.textContent).toContain(studio.group.sayOne);
    expect(page.textContent).not.toContain(studio.sayOne);
    expect(todo()).toContain(filled(studio.todo.group.right, { number: 1 }));
    await mark('A', 1);
    expect(todo()).toContain(filled(studio.todo.group.right, { number: 3 }));
    await mark('B', 3);
    // Marking in one group leaves the other.
    expect(rightIn('A', 1).getAttribute('aria-pressed')).toBe('true');
    expect(rightIn('A', 3).getAttribute('aria-pressed')).toBe('false');

    await press(studio.save);
    const { design } = request('POST', '/api/quizzes/q1/questions?version=7').request.body;
    const ids = (row: number) => design.rows[row][0].blocks.map((b: { id: string }) => b.id);
    expect(design.asks).toEqual([
      { id: expect.any(String), do: 'click', blocks: ids(0), pick: 'one', right: [ids(0)[0]] },
      { id: expect.any(String), do: 'click', blocks: ids(2), pick: 'one', right: [ids(2)[1]] },
    ]);
    expect(design.asks[0].id).not.toBe(design.asks[1].id);
  });

  it('opens a stored question with two groups and saves it unchanged', async () => {
    await start('one', question(TWO));

    expect(letters(2)).toEqual(['A', 'B']);
    expect(letters(3)).toEqual(['C', 'D']);
    expect(letters(4)).toEqual(['A', 'B']);
    expect(belongs(2).value).toBe('k1');
    expect(belongs(4).value).toBe('');
    expect((await save()).design).toEqual(TWO);
  });

  it('joins and splits groups, and keeps what is right and the points of each', async () => {
    await start('one', question(TWO));
    await eachOwnPoints();
    expect(pointLabels()).toEqual([
      filled(studio.points.ask.group, { name: 'Which country?', area: 2 }),
      // The countries stand between the capitals and the text.
      filled(studio.points.ask.group, {
        name: filled(studio.group.choice, { number: 2 }),
        area: 4,
      }),
    ]);
    for (const [i, value] of ['300', '700'].entries()) {
      pointFields()[i].value = value;
      pointFields()[i].dispatchEvent(new Event('input'));
    }
    await render();

    // The capitals join the countries: one group, and letters on from D.
    await choose(4, 1);
    expect(letters(4)).toEqual(['E', 'F']);
    expect(pointLabels()).toEqual([]);

    await choose(4, 0);
    expect(letters(4)).toEqual(['A', 'B']);
    expect(pointFields().map((field) => field.value)).toEqual(['300', '700']);
    const { design } = await save();
    expect(design.asks).toEqual([
      { ...TWO.asks[0], points: 300 },
      // Two right answers were in one group for a while: this one has one again.
      { ...TWO.asks[1], points: 700 },
    ]);
  });

  it.each([
    ['the area that was joined', 3],
    ['the other end', 2],
  ])('gives each group back what it had, split from %s', async (_, split) => {
    const design = {
      rows: TWO.rows.map((row, i) => (i === 1 ? [row[0]] : row)),
      asks: [
        { ...click('k1', ['no', 'se'], ['no']), points: 300 },
        { ...click('k2', ['os', 'be'], ['os']), pick: 'many', points: 700 },
      ],
    };
    await start('one', question(design));

    // The capitals, in area 3, join the countries, in area 2.
    await choose(3, 1);
    await choose(split, 0);

    const saved = (await save()).design;
    const asked = saved.asks.map((ask: { blocks: string[]; pick: string; points: number }) => [
      ask.blocks,
      ask.pick,
      ask.points,
    ]);
    expect(asked).toEqual([
      [['no', 'se'], 'one', 300],
      [['os', 'be'], 'many', 700],
    ]);
  });

  it.each([2, 3])(
    'lets both of two stored columns keep the points and the choice, split from area %i',
    async (split) => {
      const design = {
        rows: TWO.rows,
        asks: [
          // One right answer in each column, so that each can stand alone.
          { ...TWO.asks[0], right: ['no', 'fi'], pick: 'many', points: 300 },
          { ...TWO.asks[1], points: 700 },
        ],
      };
      await start('one', question(design));

      await choose(split, 0);

      const saved = (await save()).design;
      const asked = saved.asks.map((ask: { pick: string; points: number }) => [
        ask.pick,
        ask.points,
      ]);
      expect(asked).toEqual([
        ['many', 300],
        ['many', 300],
        ['one', 700],
      ]);
    },
  );

  it('gives a second area with the switch a group of its own, and drops a removed one', async () => {
    await start('one', question(TWO));
    await toggleAnswers(1);
    expect(letters(1)).toEqual(['A']);
    expect(belongs(1).value).toBe('');
    expect(todo()).toContain(filled(studio.todo.group.answers, { number: 1 }));
    await toggleAnswers(1);

    await press(filled(studio.removeArea, { number: 4 }));
    const { design } = await save();
    expect(design.asks).toEqual([TWO.asks[0]]);
  });

  it('cannot add a group when four things are asked for', async () => {
    const group = (n: number) => ({
      area: area(`g${n}`, text(`g${n}x`, 'Yes'), text(`g${n}y`, 'No')),
      ask: click(`c${n}`, [`g${n}x`, `g${n}y`], [`g${n}x`]),
    });
    const groups = [group(1), group(2), group(3)];
    const design = { rows: groups.map((g) => [g.area]), asks: groups.map((g) => g.ask) };
    await start('one', question(design));
    expect(addGroup().getAttribute('aria-disabled')).toBe('false');
    // The fourth thing.
    addGroup().click();
    await render();

    expect(areasShown()).toHaveLength(5);
    expect(addGroup().getAttribute('aria-disabled')).toBe('true');
    addGroup().click();
    await render();
    expect(areasShown()).toHaveLength(5);
  });

  const looks = (count: number) =>
    Array.from({ length: count }, (_, n) => [area(`e${n}`, text(`e${n}t`, 'Look'))]);

  it('gives four groups from an empty question, whose empty area takes the first name', async () => {
    await start();
    for (let i = 0; i < 4; i++) {
      addGroup().click();
      await render();
    }

    expect(areasShown()).toHaveLength(8);
    expect([2, 4, 6, 8].map((n) => letters(n))).toEqual(Array(4).fill(['A', 'B']));
    expect(addGroup().getAttribute('aria-disabled')).toBe('true');
  });

  it('adds the answers alone where only one area is free, and none where none is', async () => {
    await start('one', question({ rows: [...looks(3), ...TWO.rows], asks: TWO.asks }));
    // Three texts to look at and the four of the two groups: one area is free.
    expect(areasShown()).toHaveLength(7);
    addGroup().click();
    await render();

    expect(areasShown()).toHaveLength(8);
    expect(letters(8)).toEqual(['A', 'B']);
    expect(document.activeElement).toBe(areasShown()[7].querySelector('textarea'));
    expect(addGroup().getAttribute('aria-disabled')).toBe('true');
    addGroup().click();
    await render();
    expect(areasShown()).toHaveLength(8);
  });

  it('says nothing new of a question with one group', async () => {
    await start('one', question({ rows: TWO.rows.slice(0, 2), asks: [TWO.asks[0]] }));

    expect(button(filled(studio.rightNamed, { letter: 'A' }))).toBeTruthy();
    // Its two columns are one group, and each says which it belongs with.
    expect(belongs(2).value).toBe('k1');
    expect(belongs(3).value).toBe('k1');
    expect((await save()).design.asks).toEqual([TWO.asks[0]]);
  });

  it('shares a type with its groups as they are', async () => {
    await start('one', question(TWO));
    const share = page.querySelector<HTMLInputElement>('.share input[role=switch]')!;
    share.click();
    await render();
    await press(studio.save);
    const sent = request('PUT', '/api/quizzes/q1/questions/one?version=7');
    sent.flush(quiz({ id: 'one', ...sent.request.body }));
    await render();
    const made = request('POST', '/api/question-types').request.body;

    expect(made.design.asks.map((ask: { blocks: string[] }) => ask.blocks.length)).toEqual([4, 2]);
  });
});
