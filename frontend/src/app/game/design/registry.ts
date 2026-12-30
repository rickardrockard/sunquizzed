import type { Pin } from '../../map/map';
import { Ask, DesignAnswer } from './design';

/**
 * How each `block` is shown: as words in the answer's button, as a picture beside it, or as a map,
 * which is answered on itself.
 */
export const BLOCKS: Record<string, 'words' | 'picture' | 'map'> = {
  text: 'words',
  media: 'picture',
  map: 'map',
};

/** By `do`: the whole answer as it is after a press on a block of the ask, or on its map. */
export const ACTS: Record<
  string,
  (ask: Ask, answer: DesignAnswer | null, value: string | Pin) => DesignAnswer
> = {
  click: (ask, answer, value) => {
    const block = value as string;
    const picked = (answer?.[ask.id] ?? []) as string[];
    if (ask.pick !== 'many') {
      return { [ask.id]: [block] };
    }
    const next = picked.includes(block) ? picked.filter((id) => id !== block) : [...picked, block];
    return { [ask.id]: ask.blocks.filter((id) => next.includes(id)) };
  },
  pin: (ask, _answer, pin) => ({ [ask.id]: pin as Pin }),
};
