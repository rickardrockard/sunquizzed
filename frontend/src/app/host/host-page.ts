import { Component, computed, input } from '@angular/core';
import { HostGame } from './host-game';

/** `/host/:pin`: the screen that everyone in the room looks at. */
@Component({
  selector: 'app-host-page',
  imports: [HostGame],
  template: `
    <!-- Another PIN gets a screen of its own: nothing followed or awaited carries over. -->
    @for (game of games(); track game.pin) {
      <app-host-game [pin]="game.pin" />
    }
  `,
})
export class HostPage {
  /** From the route. */
  readonly pin = input.required<string>();
  protected readonly games = computed(() => [{ pin: this.pin() }]);
}
