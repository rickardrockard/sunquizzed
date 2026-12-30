import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ordinalKey } from './format';

/**
 * Gold, silver or bronze for first, second and third place. The place is written on it, so that
 * the colour is not all that tells them apart.
 */
@Component({
  selector: 'app-medal',
  imports: [TranslatePipe],
  template: `
    <svg viewBox="0 0 24 30" aria-hidden="true" focusable="false">
      <path class="ribbon" d="M3 0h6l5 11H8zM21 0h-6l-5 11h6z" />
      <circle cx="12" cy="19" r="10" />
      <text x="12" y="19" dy=".36em" text-anchor="middle">{{ rank() }}</text>
    </svg>
    @if (said()) {
      <span class="visually-hidden">{{
        'game.place' | translate: { place: (key() | translate: { n: rank() }) }
      }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-block;
      flex: none;
      line-height: 0;
    }
    svg {
      width: 1.6em;
      height: 2em;
    }
    .ribbon {
      fill: var(--color-accent);
    }
    circle {
      stroke: var(--color-on-medal);
      stroke-width: 1;
    }
    text {
      fill: var(--color-on-medal);
      font-family: var(--font-body);
      font-size: 13px;
      font-weight: var(--font-weight-strong);
    }
    :host([data-rank='1']) circle {
      fill: var(--color-gold);
    }
    :host([data-rank='2']) circle {
      fill: var(--color-silver);
    }
    :host([data-rank='3']) circle {
      fill: var(--color-bronze);
    }
  `,
  host: { '[attr.data-rank]': 'rank()' },
})
export class Medal {
  readonly rank = input.required<number>();
  /** Unset where the place is already said beside it. */
  readonly said = input(true);

  private readonly language = inject(TranslateService).currentLang;
  protected readonly key = computed(() => ordinalKey(this.rank(), this.language() ?? 'en'));
}

/** No medal without points: a shared first place among those who scored nothing is no win. */
export function hasMedal(standing: { rank: number; points: number }): boolean {
  return standing.rank <= 3 && standing.points > 0;
}
