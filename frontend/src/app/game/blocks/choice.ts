import { Block } from '../game-state';

/** The `choice` input and its scoring, `choice-match`, as they arrive in a live game. */

export interface Option {
  id: string;
  text: string;
}

export interface Selection {
  selected: string[];
}

export function options(definition: Block): Option[] {
  const options = definition['options'];
  return Array.isArray(options) ? (options as Option[]) : [];
}

export function selected(answer: unknown): string[] {
  const ids = (answer as Partial<Selection> | null | undefined)?.selected;
  return Array.isArray(ids) ? ids : [];
}

/** The right option ids, or null if this way of scoring is not known. */
export function correct(solution: Block | undefined): string[] | null {
  const ids = solution?.['correct'];
  return solution?.block === 'choice-match' && Array.isArray(ids) ? (ids as string[]) : null;
}

/** The translation key of an option that a type fixes, such as "True". */
export function optionKey(typeId: string, option: Option): string {
  return `questionType.${typeId}.options.${option.id}`;
}
