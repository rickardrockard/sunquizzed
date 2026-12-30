import { Component, computed, input } from '@angular/core';
import { AnswersGame } from './answers-game';

/** `/host/:pin/answers`: where the host judges free text answers, made for a phone. */
@Component({
  selector: 'app-answers-page',
  imports: [AnswersGame],
  template: `
    <!-- Another PIN gets a screen of its own: nothing followed or awaited carries over. -->
    @for (game of games(); track game.pin) {
      <app-answers-game [pin]="game.pin" />
    }
  `,
})
export class AnswersPage {
  /** From the route. */
  readonly pin = input.required<string>();
  protected readonly games = computed(() => [{ pin: this.pin() }]);
}
