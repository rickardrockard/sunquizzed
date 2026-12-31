import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { millisLeft } from './countdown';
import { GameSession } from './game-session';

/** The time left of the open question, as the server last told it. */
@Component({
  selector: 'app-timer',
  imports: [Icon, TranslatePipe],
  template: `
    @let label =
      (seconds() === 1 ? 'game.oneSecondLeft' : 'game.secondsLeft')
        | translate: { count: seconds() };
    @if (ring()) {
      <div class="ring" role="timer" [attr.aria-label]="label">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle class="track" cx="50" cy="50" r="46" />
          <!-- Gone at zero: a round cap would still show a dot. -->
          @if (share() > 0) {
            <circle
              class="left"
              cx="50"
              cy="50"
              r="46"
              pathLength="100"
              [attr.stroke-dasharray]="share() + ' 100'"
            />
          }
        </svg>
        <span class="number" aria-hidden="true">{{ seconds() }}</span>
      </div>
    } @else {
      <div class="row end" role="timer" [attr.aria-label]="label">
        <app-icon name="clock" />
        <span class="number" aria-hidden="true">{{
          'game.seconds' | translate: { count: seconds() }
        }}</span>
      </div>
    }
  `,
  styles: `
    .ring {
      position: relative;
      display: grid;
      place-items: center;
      width: var(--timer-size, clamp(6rem, min(16vw, 28vh), 20rem));
      aspect-ratio: 1;
      margin-inline: auto;
    }
    @media (max-width: 50rem) {
      .ring {
        width: 5rem;
        margin-inline: 0;
      }
    }
    svg {
      position: absolute;
      inset: 0;
      transform: rotate(-90deg);
      fill: none;
      stroke-width: 6;
      stroke-linecap: round;
    }
    .track {
      stroke: var(--color-sunken);
    }
    .left {
      stroke: var(--color-accent);
    }
    .ring .number {
      font-size: min(var(--text-stage-title), 9vw);
    }
    /* As wide as two digits, so that the line beside it does not move as they count down. */
    .row .number {
      min-width: 3em;
    }
  `,
})
export class Timer {
  /** The time limit of the question. */
  readonly limit = input.required<number>();
  /** A large ring for the host's screen, rather than a line of text. */
  readonly ring = input(false);

  private readonly session = inject(GameSession);
  readonly left = millisLeft(this.session.deadline);
  protected readonly seconds = computed(() => Math.ceil(this.left() / 1000));
  protected readonly share = computed(() => Math.min(100, (this.left() / this.limit()) * 100 || 0));
}
