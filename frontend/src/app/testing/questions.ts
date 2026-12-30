import { LiveQuestion } from '../game/game-state';

export const MULTIPLE_CHOICE = '0d7835a3-52f2-4291-9a76-09498e903d3f';
export const TRUE_OR_FALSE = 'aa69e2f4-b35f-41c8-ab8b-4b4d17367812';

export function question(multiple = false, timeLeftMillis = 20_000): LiveQuestion {
  return {
    typeId: MULTIPLE_CHOICE,
    timing: 'speed',
    timeLimitMillis: 20_000,
    timeLeftMillis,
    maxPoints: 1000,
    content: [{ block: 'text', text: 'Capitals?' }],
    input: {
      block: 'choice',
      multiple,
      options: [
        { id: 'a', text: 'Oslo' },
        { id: 'b', text: 'Bergen' },
        { id: 'c', text: 'Umeå' },
      ],
    },
  };
}

export const trueOrFalse: LiveQuestion = {
  ...question(),
  typeId: TRUE_OR_FALSE,
  input: {
    block: 'choice',
    multiple: false,
    options: [
      { id: 'true', text: 'True' },
      { id: 'false', text: 'False' },
    ],
  },
};

/** A question while it is shown alone: no options and no clock yet. */
export function beingRead(): LiveQuestion {
  const { typeId, timing, timeLimitMillis, maxPoints, content } = question();
  return {
    typeId,
    timing,
    timeLimitMillis,
    maxPoints,
    content,
    readingTimeMillis: 3000,
    readingTimeLeftMillis: 3000,
  };
}

/** A question without a time limit: the server leaves out the limit and the time left. */
export function untimed(multiple = false): LiveQuestion {
  const { typeId, maxPoints, content, input } = question(multiple);
  return { typeId, timing: 'none', maxPoints, content, input };
}

export const FREE_TEXT = 'c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634';

export function freeText(): LiveQuestion {
  return { ...question(), typeId: FREE_TEXT, input: { block: 'free-text' } };
}

export const PAIRING = '3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64';

/** Countries and capitals: the right list comes sorted by id, which is the wrong order here. */
export function pairingQuestion(): LiveQuestion {
  return {
    ...question(),
    typeId: PAIRING,
    content: [{ block: 'text', text: 'Which capital?' }],
    input: {
      block: 'pairing',
      left: [
        { id: 'no', text: 'Norway' },
        { id: 'se', text: 'Sweden' },
        { id: 'dk', text: 'Denmark' },
      ],
      right: [
        { id: 'a', text: 'Stockholm' },
        { id: 'b', text: 'Copenhagen' },
        { id: 'c', text: 'Oslo' },
      ],
    },
  };
}

export const rightPairs = { block: 'pair-match', pairs: { no: 'c', se: 'a', dk: 'b' } };
