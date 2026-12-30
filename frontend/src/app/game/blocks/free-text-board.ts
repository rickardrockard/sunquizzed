import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { Block } from '../game-state';
import { accepted } from './free-text';

/**
 * A free text question on the host's screen. It shows nothing that any player wrote; once the
 * question is closed, the accepted answers.
 */
@Component({
  selector: 'app-free-text-board',
  imports: [Icon, TranslatePipe],
  template: `
    @if (!solution()) {
      <p class="soft">{{ 'board.write' | translate }}</p>
    } @else if (right().length) {
      <p class="soft">{{ 'result.accepted' | translate }}</p>
      <ul>
        @for (text of right(); track $index) {
          <li>
            <app-icon name="check" /><span class="verbatim">{{ text }}</span>
          </li>
        }
      </ul>
    } @else {
      <p class="soft">{{ 'board.noneAccepted' | translate }}</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-3);
    }
    li {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      padding: var(--space-2) var(--space-4);
      border: var(--border-width-strong) solid var(--color-correct);
      border-radius: var(--radius-medium);
      background: var(--color-correct-wash);
      font-weight: var(--font-weight-strong);
    }
  `,
})
export class FreeTextBoard {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly solution = input<Block>();
  readonly counts = input<Record<string, number>>();
  readonly total = input.required<number>();

  protected readonly right = computed(() => accepted(this.solution()));
}
