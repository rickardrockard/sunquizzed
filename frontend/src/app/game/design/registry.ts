import { Ask, DesignAnswer } from './design';

/** How each `block` is shown: as words in the answer's button, or as a picture beside it. */
export const BLOCKS: Record<string, 'words' | 'picture'> = { text: 'words', media: 'picture' };

/** By `do`: the whole answer as it is after a press on a block of the ask. */
export const ACTS: Record<
  string,
  (ask: Ask, answer: DesignAnswer | null, block: string) => DesignAnswer
> = {
  click: (ask, answer, block) => {
    const picked = answer?.[ask.id] ?? [];
    if (ask.pick !== 'many') {
      return { [ask.id]: [block] };
    }
    const next = picked.includes(block) ? picked.filter((id) => id !== block) : [...picked, block];
    return { [ask.id]: ask.blocks.filter((id) => next.includes(id)) };
  },
};
