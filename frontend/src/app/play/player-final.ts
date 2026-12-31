import { Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Points, ordinalKey } from '../game/format';
import { GameSession } from '../game/game-session';
import { Standings } from '../game/standings';

/** Who won, and where this player ended up. It stays when the server removes the game later. */
@Component({
  selector: 'app-player-final',
  imports: [Points, Standings, TranslatePipe],
  template: `
    @let state = session.state()!;
    <div class="stack tight small center">
      <!-- With the list, the own row says who this is. -->
      @if (!shown().length) {
        <p class="strong verbatim">{{ state.me?.nickname }}</p>
      }
      <p class="soft title">{{ state.quizTitle }}</p>
    </div>
    <div class="stack tight center result">
      <h1 tabindex="-1">
        @if (place(); as place) {
          @if (place === 1) {
            {{ 'final.won' | translate }}
          } @else {
            {{ 'final.placed' | translate: { place: (ordinal() | translate: { n: place }) } }}
          }
        } @else {
          {{ 'final.over' | translate }}
        }
      </h1>
      <p class="soft">
        {{
          (state.me?.points === 1 ? 'game.pointOne' : 'game.points')
            | translate: { points: (state.me?.points ?? 0 | points) }
        }}
      </p>
    </div>
    @if (shown().length) {
      <app-standings [standings]="shown()" [own]="state.me?.nickname" />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-3);
    }
    /* All of it: there are at most four rows. */
    app-standings {
      flex: none;
      width: 100%;
    }
    /* One line: the winners need the room. */
    .title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .result {
      margin-block: auto;
    }
    app-standings {
      margin-block-end: auto;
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
  /**
   * The winners, as on the host's screen, and below them this player if not one of them. Only what
   * the state of a finished game says: the phone knows it no sooner than that screen.
   */
  protected readonly shown = computed(() => {
    const state = this.session.state();
    const all = state?.leaderboard ?? [];
    const winners = all.slice(0, 3).filter((standing) => standing.points > 0);
    const own = all.find((standing) => standing.nickname === state?.me?.nickname);
    return !winners.length || !own || winners.includes(own) ? winners : [...winners, own];
  });
  protected readonly ordinal = computed(() =>
    ordinalKey(this.place() ?? 0, this.language() ?? 'en'),
  );
}
