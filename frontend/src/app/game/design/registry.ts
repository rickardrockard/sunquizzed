import { AnswerValue, Ask, DesignAnswer } from './design';

/**
 * How each `block` is shown: as words in the answer's button, as a picture beside it, as a map,
 * which is answered on itself, as a field to type in, or as a scale to place things on.
 */
export const BLOCKS: Record<string, 'words' | 'picture' | 'map' | 'field' | 'scale'> = {
  text: 'words',
  media: 'picture',
  map: 'map',
  field: 'field',
  scale: 'scale',
};

/** The whole answer with one ask's value; null takes it out. */
function set(ask: Ask, answer: DesignAnswer | null, value: AnswerValue | null): DesignAnswer {
  const next = { ...answer };
  if (value === null) {
    delete next[ask.id];
  } else {
    next[ask.id] = value;
  }
  return next;
}

/** By `do`: the whole answer as it is after a press on a block of the ask, or a value typed. */
export const ACTS: Record<
  string,
  (ask: Ask, answer: DesignAnswer | null, value: AnswerValue | null) => DesignAnswer
> = {
  click: (ask, answer, value) => {
    const block = value as string;
    const picked = (answer?.[ask.id] ?? []) as string[];
    if (ask.pick !== 'many') {
      return set(ask, answer, [block]);
    }
    const next = picked.includes(block) ? picked.filter((id) => id !== block) : [...picked, block];
    const kept = ask.blocks.filter((id) => next.includes(id));
    // The server refuses an empty list, and with it the whole answer.
    return set(ask, answer, kept.length ? kept : null);
  },
  pin: set,
  type: set,
  name: set,
  place: set,
  drag: set,
};
