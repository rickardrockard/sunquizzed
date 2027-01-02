/** A scale and what is placed on it, see "Scale" in docs/contracts/studio.md. */

export interface ScaleBlock {
  /** Numbers from `min` to `max`, or words from `low` to `high`. */
  min?: number;
  max?: number;
  unit?: string;
  /** Each step is as many times larger. */
  growing?: boolean;
  /** Drawn with `max` first. Values are the same. */
  falling?: boolean;
  /** Whole years, those below 0 before Christ. */
  years?: boolean;
  low?: string;
  high?: string;
}

/** A thing to place: a text or a picture. */
export interface ScaleThing {
  id: string;
  text?: string;
  file?: string;
  width?: number;
  height?: number;
  /** Of a flag, once the question is closed. */
  country?: string;
  /** Not shown yet, while the question is read. */
  hidden?: boolean;
}

/** Where things are, by their ids. With words, 0 is `low` and 1 is `high`. */
export type Places = Record<string, number>;

export type ScaleRule = 'near' | 'order';

/** What is known once the question is closed. */
export interface ScaleClosed {
  /** What is right. With the rule `order` and words, only the order of these counts. */
  values: Places;
  /** How right each placed thing is, 0 to 1, and its points: said only if the server says so. */
  shares?: Record<string, number>;
  points?: Record<string, number>;
}

/** One player's answer. */
export interface ScaleGiven {
  nickname: string;
  places: Places;
}
