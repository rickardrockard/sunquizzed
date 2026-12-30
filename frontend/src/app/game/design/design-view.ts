import { Component, input, output } from '@angular/core';
import { Design, DesignAnswer, DesignCounts } from './design';

/**
 * A question's design, on the host's screen, a player's phone and as the studio's preview. It takes
 * its size from its box. The page around it sends the answer, and with `pick` `many` it has the
 * button that does.
 */
@Component({
  selector: 'app-design-view',
  template: '',
})
export class DesignView {
  readonly design = input.required<Design>();
  readonly screen = input.required<'stage' | 'phone'>();
  /** What is chosen or sent. */
  readonly answer = input<DesignAnswer | null>(null);
  /** Nothing more can be chosen. */
  readonly locked = input(false);
  /** The server has the answer. */
  readonly sent = input(false);
  /** Once the question is closed. */
  readonly solution = input<DesignAnswer>();
  readonly counts = input<DesignCounts>();
  /** How many players answered. */
  readonly total = input(0);
  /** Also show empty blocks, as dashed boxes. */
  readonly ghosts = input(false);

  /** The whole answer as it is after a press; with `pick` `one`, send it at once. */
  readonly choose = output<DesignAnswer>();
}
