import { markId } from '../../map/map';
import { Ask, Design, DesignAnswer, DesignBlock } from './design';

export const blocksOf = (design: Design): DesignBlock[] =>
  design.rows.flat().flatMap((area) => area.blocks);

const MAX_NAME = 40;

/** A name as long as a list has room for: a longer one is cut. */
export const cut = (text: string) =>
  text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1)}…` : text;

/**
 * What a typed field is called: the host's own words right before it in its area, or null. Not a
 * text that is answered with, which could tell what is right, nor a clue, which comes later.
 */
export function fieldName(design: Design, ask: Ask): string | null {
  const area = design.rows.flat().find(({ blocks }) => blocks.some((b) => b.id === ask.blocks[0]));
  const before = area?.blocks[area.blocks.findIndex((b) => b.id === ask.blocks[0]) - 1];
  if (!area || before?.block !== 'text' || before.step) {
    return null;
  }
  const answers = design.asks.some(
    ({ blocks, to }) =>
      blocks.includes(before.id) || to?.includes(before.id) || to?.includes(area.id),
  );
  // The list puts a colon of its own after the name.
  const words = (before.text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[\s:]+$/, '')
    .trim();
  return answers || !words ? null : cut(words);
}

/** The marks that a `name` ask asks for. */
export function marksOf(design: Design, ask: Ask) {
  const map = blocksOf(design).find((block) => block.id === ask.blocks[0]);
  return map?.marks ?? [];
}

/**
 * The asks whose parts can each be told right or wrong as they are filled in (ADR 0034): not where
 * the parts depend on each other, nor where one is moved about before it is done.
 */
export function judgedByPart(design: Design): Ask[] {
  const areas = new Set(design.rows.flat().map((area) => area.id));
  return design.asks.filter(
    (ask) =>
      ask.do === 'type' ||
      ask.do === 'name' ||
      (ask.do === 'click' && ask.pick !== 'many') ||
      (ask.do === 'drag' && !!ask.to?.some((id) => areas.has(id))),
  );
}

/** A plain or a number field, whose answer is done with Enter or by leaving it. */
export function isWritten(design: Design, ask: Ask): boolean {
  return ask.do === 'type' && !blocksOf(design).find((block) => block.id === ask.blocks[0])?.list;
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

/** How many parts an ask has; the marks of a set are told by whoever can expand it. */
export function askParts(design: Design, ask: Ask): number {
  if (ask.do === 'name') {
    return marksOf(design, ask).length;
  }
  return ask.do === 'place' || ask.do === 'drag' ? ask.blocks.length : 1;
}

/** Whether the question gives points of its own: by ask, or by the number right (ADR 0036). */
export const ownPoints = (design: Design): boolean =>
  !!design.pointsByCount || design.asks.some((ask) => ask.points !== undefined);

/** What a right part of an ask gives; null where only the number right counts. */
export const worthOfPart = (design: Design, ask: Ask, maxPoints: number): number | null =>
  design.pointsByCount ? null : (ask.points ?? maxPoints);

/** The most that all of a question with several parts gives. */
export function mostPoints(
  design: Design,
  maxPoints: number,
  partsOfAsk = (ask: Ask) => askParts(design, ask),
): number {
  return (
    design.pointsByCount?.at(-1) ??
    design.asks.reduce((sum, ask) => sum + (ask.points ?? maxPoints) * partsOfAsk(ask), 0)
  );
}
