import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { accepted, written } from '../game/blocks/free-text';
import { Block } from '../game/game-state';

/** What this player wrote for a free text question, and what the quiz lists as right. */
@Component({
  selector: 'app-free-text-review',
  imports: [TranslatePipe],
  template: `
    @if (yours()) {
      <p>
        <span class="soft small">{{ 'answer.yours' | translate }}</span><br />
        <span class="verbatim">{{ yours() }}</span>
      </p>
    }
    @if (right().length) {
      <div>
        <p class="soft small">{{ 'result.accepted' | translate }}</p>
        <ul>
          @for (text of right(); track $index) {
            <li class="verbatim">{{ text }}</li>
          }
        </ul>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
  `,
})
export class FreeTextReview {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly solution = input<Block>();
  readonly answer = input<unknown>();

  protected readonly yours = computed(() => written(this.answer()));
  protected readonly right = computed(() => accepted(this.solution()));
}
