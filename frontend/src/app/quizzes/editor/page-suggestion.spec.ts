import { Design, DesignBlock } from '../../game/design/design';
import { Timing } from '../../game/game-state';
import { Question } from '../quiz-api';
import { suggestedPage, suggestions } from './page-suggestion';

interface Made {
  timing?: Timing;
  /** Several asks, each with one block. */
  parts?: number;
  clues?: boolean;
  wrong?: number;
  missed?: number;
  /** One `name` ask on a map with a set of marks. */
  set?: boolean;
}

let made = 0;
function question({ timing, parts = 1, clues, wrong, missed, set }: Made = {}): Question {
  const blocks = Array.from({ length: parts }, (_, i): DesignBlock & { set?: object } => ({
    id: `b${i}`,
    block: set ? 'map' : 'text',
    ...(set && { set: { what: 'countries', of: 'europe' } }),
  }));
  if (clues) {
    blocks.push({ id: 'clue', block: 'text', step: 2 });
  }
  const design: Design = {
    rows: [[{ id: 'a', blocks }]],
    asks: Array.from({ length: parts }, (_, i) => ({
      id: `k${i}`,
      do: set ? 'name' : 'click',
      blocks: [`b${i}`],
    })),
    ...((wrong !== undefined || missed !== undefined) && { minus: { wrong, missed } }),
  };
  return { id: `q${++made}`, design, timing: timing ?? null };
}

const page = (): Question => ({
  id: `p${++made}`,
  design: { rows: [[{ id: 'a', blocks: [{ id: 'b', block: 'text' }] }]], asks: [] },
});

/** Where a line is, and the keys of what its page would say. */
const said = (entries: Question[], timing: Timing = 'speed') =>
  suggestions(entries, timing).map(
    (suggestion) =>
      suggestion &&
      suggestion.lines
        .map(({ key, params }) => key.replace('editor.rules.', '') + (params?.points ?? ''))
        .join(' '),
  );

describe('Where an info page is suggested', () => {
  const plain = () => question();
  const cases: [string, Question[], (string | null)[], Timing?][] = [
    ['a quiz of questions alike has none', [plain(), plain()], [null, null]],
    [
      'the first question, against the quiz’s timing without minus',
      [question({ timing: 'none' })],
      ['how none'],
    ],
    [
      'the first question with minus',
      [question({ parts: 2, wrong: 5, missed: 3 })],
      ['how wrong5 missed3'],
    ],
    ['own timing that is the quiz’s', [plain(), question({ timing: 'speed' })], [null, null]],
    [
      'speed set, but several parts',
      [plain(), question({ parts: 2 }), plain()],
      [null, null, null],
    ],
    ['speed set, but clues', [plain(), question({ clues: true }), plain()], [null, null, null]],
    [
      'speed set on a question of several parts after one with a limit: nothing played differs',
      [question({ timing: 'limit' }), question({ parts: 2 })],
      ['how limit', null],
    ],
    [
      'set that differs, and is played as the question of several parts before it',
      [plain(), question({ parts: 2 }), question({ timing: 'limit' })],
      [null, null, null],
    ],
    ['set and played that differ', [plain(), question({ timing: 'limit' })], [null, 'new limit']],
    [
      'minus on, and off again',
      [plain(), question({ parts: 2, wrong: 5 }), question({ parts: 2 })],
      [null, 'new wrong5', 'new noMinus'],
    ],
    ['minus for missed only', [plain(), question({ parts: 2, missed: 4 })], [null, 'new missed4']],
    ['minus in a question with one part', [plain(), question({ wrong: 5 })], [null, null]],
    [
      'minus beside a set of marks, which is of several',
      [plain(), question({ set: true, wrong: 2 })],
      [null, 'new wrong2'],
    ],
    [
      'a run alike has one line',
      [plain(), question({ timing: 'none' }), question({ timing: 'none' })],
      [null, 'new none', null],
    ],
    [
      'back to the earlier rules',
      [plain(), question({ timing: 'none' }), plain()],
      [null, 'new none', 'new speed'],
    ],
    [
      'a page right before',
      [plain(), page(), question({ timing: 'none' }), plain()],
      [null, null, null, 'new speed'],
    ],
    [
      'a page earlier in the run',
      [plain(), page(), plain(), question({ timing: 'none' })],
      [null, null, null, 'new none'],
    ],
    [
      'the first question after a page that opens the quiz',
      [page(), question({ timing: 'none' })],
      [null, null],
    ],
    [
      'pages are not what a question is compared with',
      [question({ timing: 'none' }), page(), question({ timing: 'none' })],
      ['how none', null, null],
    ],
    [
      'a quiz without a time limit',
      [question({ timing: 'none' }), question({ timing: 'limit' })],
      [null, 'new limit'],
      'none',
    ],
  ];

  it.each(cases)('%s', (_, entries, expected, timing) => {
    expect(said(entries, timing)).toEqual(expected);
  });

  it('says other things in other words, whatever the language', () => {
    const [, five] = suggestions([plain(), question({ parts: 2, wrong: 5 })], 'speed');
    const [, six] = suggestions([plain(), question({ parts: 2, wrong: 6 })], 'speed');

    expect(five!.said).not.toBe(six!.said);
  });

  it('is made into one area with a block for each line', () => {
    const [suggestion] = suggestions([question({ timing: 'none' })], 'speed');
    let next = 0;

    expect(
      suggestedPage(
        suggestion!,
        ({ key }) => key,
        () => `${++next}`,
      ),
    ).toEqual({
      rows: [
        [
          {
            id: '1',
            blocks: [
              { id: '2', block: 'text', text: 'editor.rules.how' },
              { id: '3', block: 'text', text: 'editor.rules.none' },
            ],
          },
        ],
      ],
      asks: [],
    });
  });
});
