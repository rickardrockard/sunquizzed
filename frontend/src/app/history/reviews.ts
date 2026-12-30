import { Type } from '@angular/core';
import { PairingCorrect } from '../game/blocks/pairing-correct';
import { ChoiceReview } from './choice-review';
import { FreeTextReview } from './free-text-review';

/**
 * How a closed question is shown in the history, by the name of its input block, with the inputs
 * `definition`, `typeId`, `solution` and `answer`. Apart from `game/blocks/registry.ts`, which is
 * in the first load.
 */
const REVIEWS: Record<string, Type<unknown>> = {
  choice: ChoiceReview,
  'free-text': FreeTextReview,
  // The same as on the result screen.
  pairing: PairingCorrect,
};

export function review(name: string): Type<unknown> | null {
  return Object.hasOwn(REVIEWS, name) ? REVIEWS[name] : null;
}
