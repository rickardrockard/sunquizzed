import { Block } from '../game-state';

/** The `free-text` input and its scoring, `text-match`, as they arrive in a live game. */

export const MAX_ANSWER = 100;

export interface Written {
  text: string;
}

export function written(answer: unknown): string {
  const text = (answer as Partial<Written> | null | undefined)?.text;
  return typeof text === 'string' ? text : '';
}

/** An answer as the server keeps it: NFC, trimmed, runs of spaces made one. */
export function cleaned(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** The answers that are right, those the host has accepted included. */
export function accepted(solution: Block | undefined): string[] {
  const texts = solution?.['accepted'];
  return solution?.block === 'text-match' && Array.isArray(texts) ? (texts as string[]) : [];
}
