import type { Pin, Target, View } from '../../map/map';

/** A question's design as the server stores and sends it, see docs/contracts/studio.md. */

export interface DesignBlock {
  id: string;
  /** `text`, `media`, `map` or `field`. */
  block: string;
  text?: string;
  /** A picture: the name of the uploaded file, and its size. */
  file?: string;
  width?: number;
  height?: number;
  /** A map, see `MapBlock`. */
  view?: View;
  country?: string;
  layers?: string[];
  marks?: Target[];
  /** A field for a number, its unit, or a list to choose from. */
  number?: boolean;
  unit?: string;
  list?: string | string[];
  /** Not shown yet: the block has no text, file or map, but keeps its room. */
  hidden?: boolean;
  /** A clue: the step it comes at, from 2. */
  step?: number;
  /** A map: the layers that are clues, each with its step. */
  layerSteps?: Record<string, number>;
}

export interface Area {
  id: string;
  blocks: DesignBlock[];
}

/** What the player does with which blocks. */
export interface Ask {
  id: string;
  /** `click`, `pin`, `type` or `name`. */
  do: string;
  blocks: string[];
  pick?: 'one' | 'many';
  /**
   * `click`: the ids of the blocks; `pin`: a target; `type`: what is typed; `name` has none.
   * Missing in a live game and in a type.
   */
  right?: string[] | Target | TypedRight;
}

export interface Design {
  /** Top to bottom, each of 1-3 areas side by side. */
  rows: Area[][];
  asks: Ask[];
  /** With several parts: the points that a wrong and a missed one cost. */
  minus?: { wrong?: number; missed?: number };
  /** With clues: the points from step 2 on. */
  stepPoints?: number[];
}

/** What is right in a field. */
export interface TypedRight {
  texts?: string[];
  value?: number;
  full?: number;
  none?: number;
  items?: string[];
}

/**
 * By ask id: with `click` the ids of the blocks, with `pin` the pin, with `type` a text, a number
 * or an id, with `name` the chosen id by the mark's.
 */
export type AnswerValue = string[] | Pin | string | number | Record<string, string>;
export type DesignAnswer = Record<string, AnswerValue>;

/** As an answer, but with what is right: for `name` the ids of the marks. */
export type DesignSolution = Record<string, string[] | Target | TypedRight>;

/** How many picked each block, or knew each mark, by ask id. */
export type DesignCounts = Record<string, Record<string, number>>;

/** Everyone's answers, by ask id, for the host once closed: most right first. */
export type DesignGiven = Record<
  string,
  { answer: Pin | string | number; nickname: string; share: number }[]
>;
