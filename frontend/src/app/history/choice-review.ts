import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { correct, optionKey, options, selected } from '../game/blocks/choice';
import { Block } from '../game/game-state';
import { OrStored } from '../quizzes/blocks/or-stored';
import { AnswerMark } from '../ui/answer-mark';
import { Icon } from '../ui/icon';

/** The options of a closed question, with what was right and what this player picked. */
@Component({
  selector: 'app-choice-review',
  imports: [AnswerMark, Icon, OrStored, TranslatePipe],
  template: `
    @if (definition()['multiple']) {
      <p class="soft small">{{ 'answer.selectAll' | translate }}</p>
    }
    <ul class="stack tight">
      @for (option of all(); track option.id; let index = $index) {
        @let key = optionKey(typeId(), option);
        <li class="option" [class.picked]="picked().has(option.id)">
          <app-answer-mark [index]="index" />
          <span class="stack tight grow">
            <span class="verbatim">{{ key | translate | orStored: key : option.text }}</span>
            @if (right().has(option.id) || picked().has(option.id)) {
              <span class="tags small strong">
                @if (right().has(option.id)) {
                  <span class="tag right">
                    <app-icon name="check" />{{ 'result.correctOne' | translate }}
                  </span>
                }
                @if (picked().has(option.id)) {
                  @if (right().size && !right().has(option.id)) {
                    <span class="tag wrong">
                      <app-icon name="cross" />{{ 'result.wrong' | translate }}
                    </span>
                  }
                  <span class="tag">{{ 'answer.yours' | translate }}</span>
                }
              </span>
            }
          </span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    p {
      margin-block-end: var(--space-2);
    }
    .option {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3);
      padding: var(--space-2);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
    }
    .option.picked {
      border: var(--border-width-strong) solid var(--color-edge);
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      column-gap: var(--space-4);
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
    }
    .tag.right {
      color: var(--color-correct);
    }
    .tag.wrong {
      color: var(--color-wrong);
    }
  `,
})
export class ChoiceReview {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly solution = input<Block>();
  readonly answer = input<unknown>();

  protected readonly optionKey = optionKey;
  protected readonly all = computed(() => options(this.definition()));
  protected readonly right = computed(() => new Set(correct(this.solution()) ?? []));
  protected readonly picked = computed(() => new Set(selected(this.answer())));
}
