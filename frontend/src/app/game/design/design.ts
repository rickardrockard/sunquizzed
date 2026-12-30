import type { Pin, Target, View } from '../../map/map';

/** A question's design as the server stores and sends it, see docs/contracts/studio.md. */

export interface DesignBlock {
  id: string;
  /** `text`, `media` or `map`. */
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
  /** Not shown yet: the block has no text, file or map, but keeps its room. */
  hidden?: boolean;
}

export interface Area {
  id: string;
  blocks: DesignBlock[];
}

/** What the player does with which blocks. */
export interface Ask {
  id: string;
  /** `click` or `pin`. */
  do: string;
  blocks: string[];
  pick?: 'one' | 'many';
  /** `click`: the ids of the blocks; `pin`: a target. Missing in a live game and in a type. */
  right?: string[] | Target;
}

export interface Design {
  /** Top to bottom, each of 1-3 areas side by side. */
  rows: Area[][];
  asks: Ask[];
}

/** By ask id: with `click` the ids of the blocks, with `pin` the pin. */
export type DesignAnswer = Record<string, string[] | Pin>;

/** As an answer, but with what is right. */
export type DesignSolution = Record<string, string[] | Target>;

/** How many picked each block, by ask id. */
export type DesignCounts = Record<string, Record<string, number>>;

/** Everyone's pins, by ask id, for the host once closed: most right first. */
export type DesignGiven = Record<string, { answer: Pin; nickname: string; share: number }[]>;
