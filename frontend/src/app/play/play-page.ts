import { Component, computed, input } from '@angular/core';
import { Player } from './player';

/** `/play`, where a player types the PIN, and `/play/:pin`, where the QR code leads. */
@Component({
  selector: 'app-play-page',
  imports: [Player],
  template: `
    <!-- Another PIN gets a player of its own: nothing followed or awaited carries over. -->
    @for (game of games(); track game.pin) {
      <app-player [pin]="game.pin" />
    }
  `,
})
export class PlayPage {
  /** From the route; absent at `/play`. */
  readonly pin = input<string>();
  protected readonly games = computed(() => [{ pin: this.pin() ?? '' }]);
}
