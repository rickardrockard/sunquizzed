import { Block } from '../game-state';

/** The `pairing` input and its scoring, `pair-match`, as they arrive in a live game. */

export interface Item {
  id: string;
  text: string;
}

/** From a left id to the right one. The order of the keys means nothing. */
export type Pairs = Record<string, string>;

export interface Paired {
  pairs: Pairs;
}

/** The items of a list, as they are to be shown: `left` as written, `right` sorted by id. */
export function items(definition: Block, side: 'left' | 'right'): Item[] {
  const list = definition[side];
  return Array.isArray(list) ? (list as Item[]) : [];
}

function pairsOf(value: unknown): Pairs | null {
  const pairs = (value as Partial<Paired> | null | undefined)?.pairs;
  return pairs && typeof pairs === 'object' ? pairs : null;
}

/** What an answer pairs; nothing if there is none. */
export function paired(answer: unknown): Pairs {
  return pairsOf(answer) ?? {};
}

/**
 * The right ids in the order of the left list's rows: as `answer` pairs them, and without one that
 * fits the question, in the order that the right list comes in.
 */
export function arranged(definition: Block, answer: unknown): string[] {
  const pairs = paired(answer);
  const right = items(definition, 'right').map(({ id }) => id);
  const order = items(definition, 'left').map(({ id }) => pairs[id]);
  return right.every((id) => order.includes(id)) ? order : right;
}

/** The answer that the rows show. */
export function pairing(definition: Block, order: string[]): Paired {
  const left = items(definition, 'left');
  return { pairs: Object.fromEntries(left.map(({ id }, row) => [id, order[row]])) };
}

/** The right pairs, or null if this way of scoring is not known. */
export function solutionPairs(solution: Block | undefined): Pairs | null {
  return solution?.block === 'pair-match' ? pairsOf(solution) : null;
}
