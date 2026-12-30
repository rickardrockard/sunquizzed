import { markId } from '../../map/map';
import { Ask, Design, DesignAnswer, DesignBlock } from './design';

export const blocksOf = (design: Design): DesignBlock[] =>
  design.rows.flat().flatMap((area) => area.blocks);

/** The marks that a `name` ask asks for. */
export function marksOf(design: Design, ask: Ask) {
  const map = blocksOf(design).find((block) => block.id === ask.blocks[0]);
  return map?.marks ?? [];
}

/** How many parts a question has, and how many of them are filled in. */
export function partsOf(design: Design, answer: DesignAnswer | null | undefined) {
  let count = 0;
  let done = 0;
  for (const ask of design.asks) {
    const value = answer?.[ask.id];
    if (ask.do === 'name') {
      const named = (value ?? {}) as Record<string, string>;
      for (const mark of marksOf(design, ask)) {
        count++;
        done += Object.hasOwn(named, markId(mark)) ? 1 : 0;
      }
    } else if (ask.do === 'place' || ask.do === 'drag') {
      count += ask.blocks.length;
      done += Object.keys(value ?? {}).length;
    } else {
      count++;
      done +=
        value === undefined || value === '' || (Array.isArray(value) && !value.length) ? 0 : 1;
    }
  }
  return { count, done };
}
