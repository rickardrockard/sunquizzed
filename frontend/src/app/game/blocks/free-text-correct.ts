import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Block } from '../game-state';
import { accepted, written } from './free-text';

/** What this player wrote, and the answers that are right. */
@Component({
  selector: 'app-free-text-correct',
  imports: [TranslatePipe],
  template: `
    @if (yours()) {
      <p>
        <span class="soft small">{{ 'answer.yours' | translate }}</span><br />
        <span class="strong verbatim">{{ yours() }}</span>
      </p>
    }
    @if (right().length) {
      <div>
        <p class="soft small">{{ 'result.accepted' | translate }}</p>
        <ul>
          @for (text of right(); track $index) {
            <li class="strong verbatim">{{ text }}</li>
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
      text-align: center;
    }
  `,
})
export class FreeTextCorrect {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly solution = input<Block>();
  readonly answer = input<unknown>();

  protected readonly yours = computed(() => written(this.answer()));
  protected readonly right = computed(() => accepted(this.solution()));
}
