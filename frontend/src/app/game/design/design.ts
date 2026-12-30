/** A question's design as the server stores and sends it, see docs/contracts/studio.md. */

export interface DesignBlock {
  id: string;
  /** `text` or `media` in M11. */
  block: string;
  text?: string;
  /** A picture: the name of the uploaded file, and its size. */
  file?: string;
  width?: number;
  height?: number;
  /** Not shown yet: the block has no text or file, but keeps its room. */
  hidden?: boolean;
}

export interface Area {
  id: string;
  blocks: DesignBlock[];
}

/** What the player does with which blocks. */
export interface Ask {
  id: string;
  /** `click` in M11. */
  do: string;
  blocks: string[];
  pick?: 'one' | 'many';
  /** Missing in a live game and in a type. */
  right?: string[];
}

export interface Design {
  /** Top to bottom, each of 1-3 areas side by side. */
  rows: Area[][];
  asks: Ask[];
}

/** By ask id, the ids of the blocks: an answer, and also a solution. */
export type DesignAnswer = Record<string, string[]>;

/** How many picked each block, by ask id. */
export type DesignCounts = Record<string, Record<string, number>>;
