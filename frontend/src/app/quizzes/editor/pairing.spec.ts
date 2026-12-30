import en from '../../../../public/i18n/en.json';
import {
  answer,
  close,
  filled,
  open,
  page,
  press,
  render,
  request,
  type,
} from '../../testing/harness';
import texts from '../texts.en.json';

const PAIRING = '3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64';
const pairing = {
  id: PAIRING,
  name: 'Pairing',
  content: [{ block: 'text' }],
  input: { block: 'pairing' },
  scoring: { block: 'pair-match' },
};

/** As the server has it: the right list sorted by id, which is not the order of the pairs. */
const capitals = {
  id: 'a',
  typeId: PAIRING,
  content: [{ text: 'Capitals?' }],
  timeLimitSeconds: 30,
  readingTimeSeconds: 3,
  maxPoints: 1000,
  input: {
    left: [
      { id: 'no', text: 'Norway' },
      { id: 'fi', text: 'Finland' },
    ],
    right: [
      { id: 'r1', text: 'Helsinki' },
      { id: 'r2', text: 'Oslo' },
    ],
  },
  scoring: { pairs: { no: 'r2', fi: 'r1' } },
};

const quiz = (version: number, ...questions: object[]) => ({
  id: 'q1',
  title: 'Capitals',
  version,
  updatedAt: '2026-12-27T10:15:30Z',
  timing: 'speed',
  questions,
});

const QUIZ = '/api/quizzes/q1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function start(...questions: object[]) {
  await open('/quizzes/q1');
  await answer('GET', '/api/question-types', { questionTypes: [pairing] });
  await answer('GET', QUIZ, quiz(7, ...questions));
}

const field = (selector: string) => page.querySelector<HTMLInputElement>(selector)!;
const values = (side: 'left' | 'right') =>
  [...page.querySelectorAll<HTMLInputElement>(`[id^="question-${side}-"]`)].map(
    (input) => input.value,
  );
const described = (control: Element) =>
  (control.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => page.querySelector(`#${id}`)?.textContent?.trim())
    .join(' ');
const named = (text: string, number: number) => filled(text, { number });

interface Lists {
  left: { id: string; text: string }[];
  right: { id: string; text: string }[];
}

afterEach(close);

describe('Writing a pairing question', () => {
  it('writes pairs side by side, with random ids and the right list sorted by id', async () => {
    await start();
    await press(texts.editor.add);
    await type('#question-text', 'Capitals?');
    expect(values('left')).toEqual(['', '']);

    await type('#question-left-0', 'Norway');
    await type('#question-right-0', 'Oslo');
    await type('#question-left-1', 'Sweden');
    await type('#question-right-1', 'Stockholm');
    await press(texts.editor.pairs.add);
    expect(document.activeElement).toBe(field('#question-left-2'));
    await type('#question-left-2', 'Finland');
    await type('#question-right-2', 'Helsinki');
    await press(named(texts.editor.pairs.remove, 2));
    expect(values('left')).toEqual(['Norway', 'Finland']);
    expect(values('right')).toEqual(['Oslo', 'Helsinki']);
    await press(texts.editor.save);

    const { input, scoring } = request('POST', `${QUIZ}/questions?version=7`).request.body as {
      input: Lists;
      scoring: { pairs: Record<string, string> };
    };
    const ids = [...input.left, ...input.right].map(({ id }) => id);
    ids.forEach((id) => expect(id).toMatch(UUID));
    expect(new Set(ids).size).toBe(4);
    expect(input.right.map(({ id }) => id)).toEqual(input.right.map(({ id }) => id).sort());
    const right = new Map(input.right.map(({ id, text }) => [id, text]));
    expect(input.left.map(({ id, text }) => [text, right.get(scoring.pairs[id])])).toEqual([
      ['Norway', 'Oslo'],
      ['Finland', 'Helsinki'],
    ]);
  });

  it('shows a stored question in its pairs, and keeps them when it is saved', async () => {
    await start(capitals);
    expect(page.querySelector('.questions')!.textContent!.replace(/\s+/g, ' ')).toContain(
      `Norway ${texts.editor.pairs.goesWith} Oslo`,
    );
    await press(named(texts.editor.editNamed, 1));
    expect(values('left')).toEqual(['Norway', 'Finland']);
    expect(values('right')).toEqual(['Oslo', 'Helsinki']);

    await press(texts.editor.save);
    const sent = request('PUT', `${QUIZ}/questions/a?version=7`).request.body;
    expect(sent.input).toEqual(capitals.input);
    expect(sent.scoring).toEqual(capitals.scoring);
  });

  it('shows what is missing and what the server refuses at the right field', async () => {
    await start(capitals);
    await press(named(texts.editor.editNamed, 1));
    await type('#question-left-1', ' ');
    await type('#question-right-0', 'x'.repeat(61));
    await press(texts.editor.save);
    expect(described(field('#question-left-1'))).toBe(en.errors.field.required);
    expect(described(field('#question-right-0'))).toBe(
      filled(en.errors.field.too_long, { max: 60 }),
    );

    await type('#question-left-1', 'norway');
    await type('#question-right-0', 'Oslo');
    await press(texts.editor.save);
    // The pointer counts in the list as it was sent: "Helsinki" comes first in the right one.
    await answer(
      'PUT',
      `${QUIZ}/questions/a?version=7`,
      {
        code: 'validation_failed',
        errors: [
          { pointer: '/input/left/1/text', code: 'duplicate' },
          { pointer: '/input/right/0/text', code: 'invalid' },
        ],
      },
      400,
    );
    await render();
    expect(described(field('#question-left-1'))).toBe(en.errors.field.duplicate);
    expect(described(field('#question-right-1'))).toBe(en.errors.field.invalid);
    expect(field('#question-right-0').getAttribute('aria-invalid')).toBe('false');
  });
});
