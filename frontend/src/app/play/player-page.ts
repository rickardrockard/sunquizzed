import { Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ConnectionStatus } from '../game/connection-status';
import { Points } from '../game/format';
import { GameSession } from '../game/game-session';
import { InfoPage } from '../game/info-page';
import { Steps } from '../game/steps';
import { LanguageChoice } from '../ui/language-choice';

/** An info page in a live game, as the player sees it. */
@Component({
  selector: 'app-player-page',
  imports: [ConnectionStatus, InfoPage, LanguageChoice, Points, Steps, TranslatePipe],
  template: `
    @let state = session.state()!;
    <main class="phone player with-bar">
      <div class="scroll">
        <div class="stack tight">
          <div class="row spread small">
            <span class="strong verbatim">{{ state.me?.nickname }}</span>
            <span class="soft">{{
              (state.me?.points === 1 ? 'game.pointOne' : 'game.points')
                | translate: { points: (state.me?.points ?? 0 | points) }
            }}</span>
          </div>
          <app-steps [current]="state.questionNumber" [count]="state.questionCount" [over]="true" />
        </div>
        <app-info-page [design]="state.page!.design" [playback]="state.page!.playback" />
        <app-language-choice [docs]="false" />
      </div>
      <div class="bar">
        <app-connection-status [lost]="session.status() === 'lost'" detail="lobby.lostPlayer" />
        <p class="center soft">{{ 'game.hostGoesOn' | translate }}</p>
      </div>
    </main>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class PlayerPage {
  protected readonly session = inject(GameSession);
}
