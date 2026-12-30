import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Points, ordinalKey } from '../game/format';
import { GameSession } from '../game/game-session';
import { Medal, hasMedal } from '../game/medal';
import { Standings } from '../game/standings';
import { sizeWatcher } from '../ui/resize';

/** Up to how many winners they are named. */
const NAMED = 3;

/**
 * The end of a game: the three best on a podium, and those after them. Where that does not fit,
 * everyone is in a list instead.
 */
@Component({
  selector: 'app-host-final',
  imports: [Medal, Points, Standings, TranslatePipe],
  template: `
    @if (winners(); as winners) {
      <h1 class="center" tabindex="-1">
        {{
          (winners.names ? 'host.congratulations' : 'host.result')
            | translate: { names: winners.names }
        }}
      </h1>
    } @else {
      <h1 class="center" tabindex="-1">{{ 'final.over' | translate }}</h1>
      <p class="center soft">
        {{ (standings().length ? 'host.noPoints' : 'host.noPlayers') | translate }}
      </p>
    }
    <div #area class="area" [class.listing]="listing()">
      <!-- Stays when the list is shown, unseen: it says when there is room for it again. -->
      <div #whole class="whole" [attr.inert]="listing() ? '' : null">
        @if (podium().length) {
          <ol class="podium">
            @for (standing of podium(); track $index) {
              <li>
                <span class="who">
                  @if (standing.medal) {
                    <!-- The block below says the place. -->
                    <app-medal [rank]="standing.rank" [said]="false" />
                  }
                  <span class="strong verbatim">{{ standing.nickname }}</span>
                </span>
                <span class="soft">{{
                  (standing.points === 1 ? 'game.pointOne' : 'game.points')
                    | translate: { points: (standing.points | points) }
                }}</span>
                <span class="block" [attr.data-rank]="standing.rank">
                  <span class="number" aria-hidden="true">{{ standing.rank }}</span>
                  <span class="visually-hidden">{{
                    'game.place'
                      | translate: { place: (standing.key | translate: { n: standing.rank }) }
                  }}</span>
                </span>
              </li>
            }
          </ol>
        }
        @if (rest().length) {
          <ol class="rest" [attr.start]="podium().length ? podium().length + 1 : null">
            @for (standing of rest(); track $index) {
              <li>
                <!-- No place without points. -->
                @if (standing.medal) {
                  <app-medal [rank]="standing.rank" />
                } @else if (standing.points > 0) {
                  <span class="number">{{ standing.rank }}</span>
                }
                <span class="verbatim">{{ standing.nickname }}</span>
                <span class="soft">{{
                  (standing.points === 1 ? 'game.pointOne' : 'game.points')
                    | translate: { points: (standing.points | points) }
                }}</span>
              </li>
            }
          </ol>
        }
      </div>
      @if (listing()) {
        <app-standings [standings]="standings()" />
      }
    </div>
  `,
  styles: `
    /* The room that is left, which what is shown is measured against. */
    :host {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      justify-content: center;
      gap: 2vh;
      min-height: min(14rem, 100%);
    }
    .area {
      position: relative;
      display: flex;
      flex: 0 1 auto;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
    }
    .area.listing {
      flex: 1 1 0;
      justify-content: center;
    }
    .whole {
      display: flex;
      flex: none;
      flex-direction: column;
      gap: 2vh;
    }
    .listing .whole {
      position: absolute;
      inset-inline: 0;
      top: 0;
      visibility: hidden;
    }
    .who {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.4em;
      max-width: 100%;
    }
    .who .verbatim {
      min-width: 0;
    }
    .podium {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      gap: 1.5vw;
    }
    .podium li {
      display: flex;
      flex: 0 1 20rem;
      flex-direction: column;
      align-items: center;
      gap: 0.5vh;
      min-width: 0;
      text-align: center;
    }
    /* The best in the middle, read first all the same. */
    .podium li:nth-child(1) {
      order: 2;
    }
    .podium li:nth-child(2) {
      order: 1;
    }
    .podium li:nth-child(3) {
      order: 3;
    }
    .block {
      display: grid;
      align-content: center;
      width: 100%;
      height: max(3.5rem, 12vh);
      border: var(--border-width) solid var(--color-line);
      border-bottom: var(--border-width-strong) solid var(--color-accent);
      border-radius: var(--radius-large) var(--radius-large) 0 0;
      background: var(--color-accent-wash);
    }
    .block[data-rank='1'] {
      height: max(4.5rem, 18vh);
    }
    .block[data-rank='3'] {
      height: max(3rem, 8vh);
    }
    .block .number {
      font-size: min(var(--text-stage-title), 9vw);
      line-height: 1;
    }
    .rest {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-3);
    }
    .rest li {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75em;
      align-items: center;
      padding: 0.5vh 1.25em;
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-pill);
      background: var(--color-surface);
    }
    @media (max-width: 30rem) {
      .podium {
        flex-direction: column;
        align-items: stretch;
      }
      /* One under another, each with its place first. */
      .podium li {
        flex: none;
        flex-direction: column-reverse;
      }
      .podium li:nth-child(n) {
        order: 0;
      }
      .block,
      .block[data-rank] {
        height: auto;
        padding-block: var(--space-1);
      }
    }
  `,
})
export class HostFinal {
  private readonly session = inject(GameSession);
  private readonly language = inject(TranslateService).currentLang;

  protected readonly standings = computed(() => this.session.state()?.leaderboard ?? []);
  protected readonly podium = computed(() =>
    this.standings()
      .slice(0, 3)
      .filter((standing) => standing.points > 0)
      .map((standing) => ({
        ...standing,
        medal: hasMedal(standing),
        key: ordinalKey(standing.rank, this.language() ?? 'en'),
      })),
  );
  protected readonly rest = computed(() =>
    this.standings()
      .slice(this.podium().length)
      .map((standing) => ({ ...standing, medal: hasMedal(standing) })),
  );
  /** Not everyone fits on the podium and after it. */
  protected readonly listing = signal(false);
  private readonly area = viewChild.required<ElementRef<HTMLElement>>('area');
  private readonly whole = viewChild.required<ElementRef<HTMLElement>>('whole');

  constructor() {
    const measure = () =>
      this.listing.set(
        this.whole().nativeElement.offsetHeight > this.area().nativeElement.clientHeight + 1,
      );
    const watch = sizeWatcher(measure);
    let watching = false;
    afterRenderEffect(() => {
      this.standings();
      if (!watching) {
        watching = true;
        watch(this.area().nativeElement, this.whole().nativeElement);
      }
      measure();
    });
  }

  /** Null if nobody scored: there is then no one to congratulate. */
  protected readonly winners = computed(() => {
    const first = this.standings().filter((standing) => standing.rank === 1 && standing.points > 0);
    if (!first.length) {
      return null;
    }
    const names =
      first.length > NAMED
        ? ''
        : new Intl.ListFormat(this.language() ?? 'en').format(
            first.map((standing) => standing.nickname),
          );
    return { names };
  });
}
