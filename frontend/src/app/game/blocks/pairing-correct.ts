import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { Block } from '../game-state';
import { items, paired, solutionPairs } from './pairing';

/**
 * The right pairs of a closed question, and where the player had another, what that was. On the
 * result screen and in the history.
 */
@Component({
  selector: 'app-pairing-correct',
  imports: [Icon, TranslatePipe],
  template: `
    @if (pairs().length) {
      <p class="small soft">{{ 'pairing.right' | translate }}</p>
      <ul class="stack tight">
        @for (pair of pairs(); track pair.id) {
          <li [class.hit]="pair.hit" [class.miss]="pair.had !== null">
            <span class="strong verbatim">{{ pair.left }}</span>
            <app-icon class="link" name="next" />
            <span class="visually-hidden">&ngsp;{{ 'board.goesWith' | translate }}&ngsp;</span>
            <span class="strong verbatim">{{ pair.right }}</span>
            &ngsp;<span class="mark">
              @if (pair.hit) {
                <app-icon name="check" />
                <span class="visually-hidden">&ngsp;{{ 'pairing.hit' | translate }}</span>
              }
            </span>
            @if (pair.had !== null) {
              &ngsp;<span class="had small">
                <app-icon name="cross" />
                <span class="verbatim">{{ 'pairing.had' | translate: { text: pair.had } }}</span>
              </span>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      text-align: start;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) var(--size-icon) minmax(0, 1fr) var(--size-icon);
      align-items: center;
      gap: var(--space-1) var(--space-2);
      padding: var(--space-2) var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      line-height: var(--line-tight);
      hyphens: auto;
    }
    li.hit {
      border-color: var(--color-correct);
    }
    li.miss {
      border-color: var(--color-wrong);
    }
    .link {
      color: var(--color-ink-soft);
    }
    .mark {
      color: var(--color-correct);
    }
    .had {
      display: flex;
      grid-column: 1 / -1;
      align-items: flex-start;
      gap: var(--space-2);
    }
    .had app-icon {
      color: var(--color-wrong);
    }
  `,
})
export class PairingCorrect {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly solution = input<Block>();
  readonly answer = input<unknown>();

  protected readonly pairs = computed(() => {
    const solution = solutionPairs(this.solution());
    if (!solution) {
      return [];
    }
    const texts = new Map(items(this.definition(), 'right').map(({ id, text }) => [id, text]));
    const given = paired(this.answer());
    return items(this.definition(), 'left').map(({ id, text }) => ({
      id,
      left: text,
      right: texts.get(solution[id]) ?? '',
      hit: given[id] === solution[id],
      // Null without an answer, or where it was right.
      had: given[id] && given[id] !== solution[id] ? (texts.get(given[id]) ?? null) : null,
    }));
  });
}
