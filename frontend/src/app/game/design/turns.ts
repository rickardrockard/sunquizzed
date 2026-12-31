import { Design, DesignBlock } from './design';

/** A clue that shares its area's one place with the others. */
export interface Turn {
  /** The step it comes at. */
  at: number;
  /** Not there now: still to come, or a later one has taken its place. */
  off: boolean;
}

/**
 * With `replaceClues`: in each area, a new clue takes the place of what was shown before it
 * (docs/contracts/studio.md, "Clues"). Read off the design as it is, so that it holds at every
 * step, once closed and in the history.
 */
export function turnsOf(design: Design): Map<string, Turn> {
  const turns = new Map<string, Turn>();
  if (!design.replaceClues) {
    return turns;
  }
  // What is answered with or dragged to, and the area that holds it, keeps all it has.
  const asked = new Set(
    design.asks
      .filter((ask) => ask.do !== 'type')
      .flatMap((ask) => [...ask.blocks, ...(ask.to ?? [])]),
  );
  for (const area of design.rows.flat()) {
    if (asked.has(area.id) || area.blocks.some((block) => asked.has(block.id))) {
      continue;
    }
    const taking = area.blocks.filter(takesTurns);
    if (!taking.some((block) => (block.step ?? 1) > 1)) {
      continue;
    }
    const now = Math.max(
      1,
      ...taking.filter((block) => !block.hidden).map((block) => block.step ?? 1),
    );
    for (const block of taking) {
      const at = block.step ?? 1;
      turns.set(block.id, { at, off: !!block.hidden || at < now });
    }
  }
  return turns;
}

/**
 * Texts, pictures, sound and video. A question from the start stays, and so does a sound or video
 * whose later parts are clues of their own.
 */
function takesTurns(block: DesignBlock): boolean {
  if (block.block !== 'text' && block.block !== 'media') {
    return false;
  }
  if (block.block === 'text' && !block.step && /[?？]\s*$/.test(block.text ?? '')) {
    return false;
  }
  return !block.parts?.some((part) => (part.step ?? 0) > (block.step ?? 1));
}
