import { Design, DesignBlock } from '../game/design/design';
import { LiveQuestion } from '../game/game-state';

export const text = (id: string, words: string): DesignBlock => ({
  id,
  block: 'text',
  text: words,
});

/** A question to click an answer of: its words above, the options `a`, `b`, ... below. */
export function choices(asked: string, options: string[], pick: 'one' | 'many' = 'one'): Design {
  const blocks = options.map((option, i) => text('abcdef'[i], option));
  return {
    rows: [[{ id: 'a1', blocks: [text('q', asked)] }], [{ id: 'a2', blocks }]],
    asks: [{ id: 'k1', do: 'click', pick, blocks: blocks.map((block) => block.id) }],
  };
}

export function question(multiple = false, timeLeftMillis = 20_000): LiveQuestion {
  return {
    design: choices('Capitals?', ['Oslo', 'Bergen', 'Umeå'], multiple ? 'many' : 'one'),
    timing: 'speed',
    timeLimitMillis: 20_000,
    timeLeftMillis,
    maxPoints: 1000,
  };
}

export const trueOrFalse: LiveQuestion = {
  ...question(),
  design: choices('Capitals?', ['True', 'False']),
};

/** A question while it is shown alone: the options keep their room, and there is no clock yet. */
export function beingRead(): LiveQuestion {
  const { design, timing, timeLimitMillis, maxPoints } = question();
  const hidden = design.asks.flatMap((ask) => ask.blocks);
  return {
    design: {
      ...design,
      rows: design.rows.map((row) =>
        row.map((area) => ({
          ...area,
          blocks: area.blocks.map((block) =>
            hidden.includes(block.id) ? { id: block.id, block: block.block, hidden: true } : block,
          ),
        })),
      ),
    },
    timing,
    timeLimitMillis,
    maxPoints,
    readingTimeMillis: 3000,
    readingTimeLeftMillis: 3000,
  };
}

/** A question without a time limit: the server leaves out the limit and the time left. */
export function untimed(multiple = false): LiveQuestion {
  const { design, maxPoints } = question(multiple);
  return { design, timing: 'none', maxPoints };
}

/** A question with one field to write the answer in. */
export function freeText(): LiveQuestion {
  return {
    ...question(),
    design: {
      rows: [[{ id: 'a1', blocks: [text('q', 'Capitals?'), { id: 'f', block: 'field' }] }]],
      asks: [{ id: 'k1', do: 'type', blocks: ['f'] }],
    },
  };
}
