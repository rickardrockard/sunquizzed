import { Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Points, ordinalKey } from '../game/format';
import { GameSession } from '../game/game-session';
import { Standings } from '../game/standings';

/** Where a player ended up. It stays when the server removes the game later. */
@Component({
  selector: 'app-player-final',
  imports: [Points, Standings, TranslatePipe],
  template: `
    @let state = session.state()!;
    <div class="row spread small">
      <span class="strong verbatim">{{ state.me?.nickname }}</span>
      <span class="soft">{{ state.quizTitle }}</span>
    </div>
    <div class="stack center result">
      @if (place(); as place) {
        <div class="verdict calm" aria-hidden="true">
          <span class="number rank">{{ place | points }}</span>
        </div>
        <h1 tabindex="-1">
          @if (place === 1) {
            {{ 'final.won' | translate }}
          } @else {
            {{ 'final.placed' | translate: { place: (ordinal() | translate: { n: place }) } }}
          }
        </h1>
      } @else {
        <h1 tabindex="-1">{{ 'final.over' | translate }}</h1>
      }
      <p class="soft">
        {{
          (state.me?.points === 1 ? 'game.pointOne' : 'game.points')
            | translate: { points: (state.me?.points ?? 0 | points) }
        }}
      </p>
    </div>
    @if (state.leaderboard; as standings) {
      <section class="stack tight">
        <h2>{{ 'game.board' | translate }}</h2>
        <app-standings [standings]="standings" [own]="state.me?.nickname" />
      </section>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-5);
    }
    /* Never more than part of the phone, so that the page stays easy to scroll past it. */
    app-standings {
      width: 100%;
      min-height: 9rem;
      max-height: min(18rem, 35dvh);
    }
    .result {
      margin-block: auto;
    }
    .rank {
      font-size: var(--text-hero);
      line-height: 1;
    }
  `,
})
export class PlayerFinal {
  protected readonly session = inject(GameSession);
  private readonly language = inject(TranslateService).currentLang;

  /** None without points: a shared first place among those who scored nothing is no win. */
  protected readonly place = computed(() => {
    const me = this.session.state()?.me;
    return me && me.points > 0 ? me.rank : null;
  });
  protected readonly ordinal = computed(() =>
    ordinalKey(this.place() ?? 0, this.language() ?? 'en'),
  );
}
