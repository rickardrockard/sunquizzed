import { Type } from '@angular/core';
import { Block } from '../game-state';
import { ChoiceAnswer, choiceSubmit } from './choice-answer';
import { ChoiceCorrect } from './choice-correct';
import { FreeTextAnswer } from './free-text-answer';
import { FreeTextCorrect } from './free-text-correct';
import { LiveText } from './live-text';
import { PairingAnswer, pairingSubmit } from './pairing-answer';
import { PairingCorrect } from './pairing-correct';

/** How an input block is played. A new block is one more entry here and one in `boards.ts`. */
export interface LiveInput {
  /**
   * The phone's way to answer, with the inputs `definition`, `typeId`, `locked`, `answer` (what was
   * chosen or sent), `sent`, and the callbacks `choose` (keep a draft) and `send`.
   */
  answer: Type<unknown>;
  /**
   * The button that sends a draft, if a press does not send by itself: its text, whether the draft
   * is an answer yet, the id of an element of the block that says more about it, and what it sends
   * if that is not the draft alone, as where there is an answer before anything is chosen. Null
   * when there is no such button.
   */
  submit(
    definition: Block,
    draft: unknown,
  ): { key: string; count: number; ready: boolean; describedBy?: string; answer?: unknown } | null;
  /** The right answer on a phone, with the inputs `definition`, `typeId`, `solution` and `answer`. */
  correct: Type<unknown>;
  /** The right answer is shown also to who was right, as where there may be more than one. */
  correctAlways?: boolean;
  /**
   * The answer is written rather than pressed: keeping the draft must not wait out the moment in
   * which options take no press.
   */
  typed?: boolean;
}

/** Components with the input `value`: the content block with its question's values. */
const CONTENT: Record<string, Type<unknown>> = {
  text: LiveText,
};

const INPUTS: Record<string, LiveInput> = {
  choice: {
    answer: ChoiceAnswer,
    submit: choiceSubmit,
    correct: ChoiceCorrect,
  },
  'free-text': {
    answer: FreeTextAnswer,
    // The button is beside the field, where the on-screen keyboard leaves it in sight.
    submit: () => null,
    correct: FreeTextCorrect,
    correctAlways: true,
    typed: true,
  },
  pairing: {
    answer: PairingAnswer,
    submit: pairingSubmit,
    correct: PairingCorrect,
    correctAlways: true,
  },
};

export function liveContent(name: string): Type<unknown> | null {
  return Object.hasOwn(CONTENT, name) ? CONTENT[name] : null;
}

export function liveInput(name: string): LiveInput | null {
  return Object.hasOwn(INPUTS, name) ? INPUTS[name] : null;
}
