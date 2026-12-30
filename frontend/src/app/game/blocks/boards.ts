import { Type } from '@angular/core';
import { ChoiceBoard } from './choice-board';
import { FreeTextBoard } from './free-text-board';
import { PairingBoard } from './pairing-board';

/**
 * How an input block is shown on the host's screen, with the inputs `definition`, `typeId`,
 * `solution`, `counts` and `total`. Apart from `registry.ts`, so that phones do not load it.
 */
const BOARDS: Record<string, Type<unknown>> = {
  choice: ChoiceBoard,
  'free-text': FreeTextBoard,
  pairing: PairingBoard,
};

export function liveBoard(name: string): Type<unknown> | null {
  return Object.hasOwn(BOARDS, name) ? BOARDS[name] : null;
}
