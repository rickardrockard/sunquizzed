import type { Pin, Target, View } from '../../map/map';
import type { Places } from '../../scale/scale';
import type { Part } from '../media/parts-player';

/** A question's design as the server stores and sends it, see docs/contracts/studio.md. */

/** How right an answer was, as far as the server says. */
export interface Scored {
  share?: number;
  /** With several parts: by ask, and then by block. */
  shares?: Record<string, Record<string, number>>;
}

export interface DesignBlock {
  id: string;
  /** `text`, `media`, `map` or `field`. */
  block: string;
  text?: string;
  /** A picture: the name of the uploaded file, and its size. */
  file?: string;
  width?: number;
  height?: number;
  /** Of a sound, video or flag, set by the server; a picture has none. */
  kind?: 'sound' | 'video' | 'flag';
  /**
   * The parts that are played, in this order; without any, all of the file. One still to come as a
   * clue has `step` and `hidden`, and no times.
   */
  parts?: (Partial<Part> & { step?: number; hidden?: boolean })[];
  /** A map, see `MapBlock`. */
  view?: View;
  /** Also of a flag, and only once the question is closed: its country's code. */
  country?: string;
  layers?: string[];
  marks?: Target[];
  /** A field for a number, its unit, or a list to choose from. */
  number?: boolean;
  unit?: string;
  list?: string | string[];
  /** A scale: numbers from `min` to `max`, or words from `low` to `high`. */
  min?: number;
  max?: number;
  growing?: boolean;
  falling?: boolean;
  years?: boolean;
  low?: string;
  high?: string;
  /** Not shown yet: the block has no text, file or map, but keeps its room. */
  hidden?: boolean;
  /** With `replaceClues`: no clue takes its place. */
  stays?: boolean;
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
  /** `click`, `pin`, `type`, `name`, `place` or `drag`. */
  do: string;
  /** `place`: the scale that the blocks are placed on, and how they are judged. */
  on?: string;
  rule?: 'near' | 'order';
  /** `drag`: the blocks to pair with, or the areas to sort into. */
  to?: string[];
  blocks: string[];
  pick?: 'one' | 'many';
  /** With points of their own (ADR 0036): what each right part of this ask gives. */
  points?: number;
  /**
   * `click`: the ids of the blocks; `pin`: a target; `type`: what is typed; `name` has none;
   * `place`: the values; `drag`: each thing's place.
   * Missing in a live game and in a type.
   */
  right?:
    | string[]
    | Target
    | TypedRight
    | Record<string, string>
    | { values: Places; full?: number; none?: number };
}

export interface Design {
  /** Top to bottom, each of 1-3 areas side by side. */
  rows: Area[][];
  asks: Ask[];
  /** With several parts: the points that a wrong and a missed one cost. */
  minus?: { wrong?: number; missed?: number };
  /** Points by how many parts are right, from 1: then there are no points by part. */
  pointsByCount?: number[];
  /** With clues: the points from step 2 on. */
  stepPoints?: number[];
  /** With clues: a new one takes the place of the one before, see `turnsOf`. */
  replaceClues?: boolean;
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
 * What is filled in from the start and cannot be changed, by ask id: all of the ask, or the ids of
 * some of its blocks or marks. The answer holds what is filled in.
 */
export type FixedParts = Record<string, true | string[]>;

/** The ids among `all` of one ask's parts that are fixed. */
export const fixedOf = (fixed: FixedParts, ask: Ask, all: string[] = ask.blocks): string[] => {
  const of = fixed[ask.id];
  return of === true ? all : (of ?? []);
};

/**
 * The parts that have been told right or wrong before the question is closed, by the ids of asks:
 * what is right in them, and the share of each, by part where the ask has several. A typed text
 * that is yet to be ruled on has no share.
 */
export interface JudgedParts {
  solution: DesignSolution;
  shares: Record<string, number | Record<string, number>>;
}

/**
 * By ask id: with `click` the ids of the blocks, with `pin` the pin, with `type` a text, a number
 * or an id, with `name` the chosen id by the mark's, with `place` where each block is.
 */
export type AnswerValue = string[] | Pin | string | number | Record<string, string> | Places;
export type DesignAnswer = Record<string, AnswerValue>;

/** As an answer, but with what is right: for `name` the ids of the marks. */
export type DesignSolution = Record<
  string,
  string[] | Target | TypedRight | Places | Record<string, string>
>;

/** How many picked each block, or knew each mark, by ask id. */
export type DesignCounts = Record<string, Record<string, number>>;

/** Everyone's answers, by ask id, for the host once closed: most right first. */
export type DesignGiven = Record<
  string,
  { answer: Pin | string | number | Places; nickname: string; share: number }[]
>;
