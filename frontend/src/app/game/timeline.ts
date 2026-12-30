import { Component, computed, inject, input } from '@angular/core';
import { millisLeft } from './countdown';
import { GameSession } from './game-session';

/**
 * A time as a line, which words beside it tell of. The answer time is a line across the page that
 * shortens. The time to read is a short, outlined one that fills: no clock is running yet.
 */
@Component({
  selector: 'app-timeline',
  template: `<span [style.--share.%]="share()"></span>`,
  host: { 'aria-hidden': 'true', '[class.filling]': 'filling()' },
  styles: `
    :host {
      display: block;
      height: 0.625rem;
      overflow: hidden;
      border-radius: var(--radius-pill);
      background: var(--color-sunken);
    }
    span {
      display: block;
      width: var(--share);
      height: 100%;
      border-radius: var(--radius-pill);
      background: var(--color-accent);
    }
    :host.filling {
      width: min(14em, 100%);
      height: 0.875em;
      padding: 0.1875em;
      border: var(--border-width) solid var(--color-edge);
      background: transparent;
    }
    /* Between two counts of the clock. */
    :host.filling span {
      transition: width 100ms linear;
    }
    /* In quarters, where the browser can: it is otherwise as above. */
    @media (prefers-reduced-motion: reduce) {
      :host.filling span {
        width: round(down, var(--share), 25%);
        transition: none;
      }
    }
  `,
})
export class Timeline {
  /** The whole time: the question's time limit, or with `filling` its time to read. */
  readonly limit = input.required<number>();
  readonly filling = input(false);

  private readonly session = inject(GameSession);
  private readonly left = millisLeft(
    computed(() => (this.filling() ? this.session.readingDeadline() : this.session.deadline())),
  );
  protected readonly share = computed(() => {
    const left = Math.min(100, (this.left() / this.limit()) * 100 || 0);
    return this.filling() ? 100 - left : left;
  });
}
