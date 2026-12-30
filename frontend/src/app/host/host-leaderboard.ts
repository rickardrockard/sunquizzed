import { Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { GameSession } from '../game/game-session';
import { Standings } from '../game/standings';

/** The standings between two questions. */
@Component({
  selector: 'app-host-leaderboard',
  imports: [Standings, TranslatePipe],
  template: `
    <h1 class="center" tabindex="-1">{{ 'game.board' | translate }}</h1>
    <app-standings [standings]="session.state()?.leaderboard ?? []" [gains]="true" />
  `,
  styles: `
    /* The room that is left, so that the list scrolls rather than the screen. */
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      justify-content: center;
      gap: 2vh;
      min-height: min(14rem, 100%);
    }
  `,
})
export class HostLeaderboard {
  protected readonly session = inject(GameSession);
}
