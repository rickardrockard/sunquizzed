/** The state of a live game as the server sends it, see "State" in docs/contracts/live-game.md. */

import type { Design, DesignCounts, DesignGiven, DesignSolution } from './design/design';

export type Role = 'host' | 'player';

export type Phase =
  'LOBBY' | 'QUESTION_READING' | 'QUESTION_OPEN' | 'QUESTION_CLOSED' | 'LEADERBOARD' | 'FINISHED';

/** How a question is timed, see ADR 0014: a limit where faster gives more, a limit, or neither. */
export const TIMINGS = ['speed', 'limit', 'none'] as const;
export type Timing = (typeof TIMINGS)[number];

export interface Block {
  block: string;
  [parameter: string]: unknown;
}

/** A question has either `design`, or `typeId`, `content` and `input`. */
export interface LiveQuestion {
  design?: Design;
  typeId?: string;
  timing: Timing;
  /** Missing without a time limit, and so is `timeLeftMillis`: then there is no clock. */
  timeLimitMillis?: number;
  timeLeftMillis?: number;
  /** While the question is shown alone, before its options and clock: how long that is, and left. */
  readingTimeMillis?: number;
  readingTimeLeftMillis?: number;
  maxPoints: number;
  /** With clues: the step that is shown, from 1, and how many there are. */
  step?: number;
  stepCount?: number;
  /** Where sound and video play: on the host's screen, or on each player's phone. */
  playback?: 'host' | 'players';
  content?: Block[];
  /** Missing while the question is shown alone. */
  input?: Block;
}

/** The free text answers that are equal to each other, which the host rules on as one. */
export interface AnswerGroup {
  /** In a design, the ask that the answer is to. */
  ask?: string;
  key: string;
  text: string;
  count: number;
  /** Missing while it waits for a ruling. */
  correct?: boolean;
}

export interface Ruling {
  ask?: string;
  key: string;
  correct: boolean;
}

export interface PlayerEntry {
  id: string;
  nickname: string;
  connected: boolean;
}

export interface Standing {
  rank: number;
  nickname: string;
  points: number;
  gained: number;
}

/** Fields that do not apply are left out. */
export interface GameState {
  revision: number;
  role: Role;
  state: Phase;
  quizTitle: string;
  questionNumber: number;
  questionCount: number;
  playerCount: number;
  question?: LiveQuestion;
  solution?: Block | DesignSolution;
  me?: { nickname: string; points: number; rank: number };
  playing?: boolean;
  answer?: unknown;
  /** With several parts: what is filled in and not sent, as the server has it. */
  draft?: unknown;
  result?: {
    share: number;
    points: number;
    right?: number;
    wrong?: number;
    missed?: number;
    /** What a right part gave at the step at which the player answered. */
    maxPoints?: number;
    /** With several parts: how right each is, by ask and then by block. */
    shares?: Record<string, Record<string, number>>;
  };
  answers?: {
    received: number;
    expected: number;
    /** In place of `counts` for a pin, once closed. */
    given?: DesignGiven;
    counts?: Record<string, number> | DesignCounts;
    /** For free text: each distinct answer, in the order that they first arrived. */
    groups?: AnswerGroup[];
  };
  players?: PlayerEntry[];
  publicUrl?: string;
  /** A host plays alone, to try the quiz: there is nobody to invite, list or go on to. */
  trial?: boolean;
  leaderboard?: Standing[];
}

/** The question is closed, and the game has not moved on to the next one. */
export function hasClosed(state: GameState): boolean {
  return state.state === 'QUESTION_CLOSED' || state.state === 'LEADERBOARD';
}

/** How many distinct answers the host has yet to judge. */
export function waitingAnswers(state: GameState): number {
  return state.answers?.groups?.filter((group) => group.correct === undefined).length ?? 0;
}

/** A PIN as it is shown: "482 193". */
export function formatPin(pin: string): string {
  return pin.replace(/^(\d{3})(\d{3})$/, '$1 $2');
}

/** A PIN as typed or pasted, without the spaces it may have. */
export function typedPin(text: string): string {
  return text.replace(/\s/g, '');
}

export function isPin(text: string): boolean {
  return /^\d{6}$/.test(text);
}
