import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { OrStored } from '../../quizzes/blocks/or-stored';
import { AnswerMark } from '../../ui/answer-mark';
import { Block } from '../game-state';
import { correct, optionKey, options, selected } from './choice';

/** What would have been right, for a player who did not get it. */
@Component({
  selector: 'app-choice-correct',
  imports: [AnswerMark, OrStored, TranslatePipe],
  template: `
    @if (right().length) {
      <div class="card stack tight">
        <p class="small soft">
          {{ (right().length === 1 ? 'result.correctOne' : 'result.correctMany') | translate }}
        </p>
        <ul class="stack tight">
          @for (option of right(); track option.id) {
            @let key = optionKey(typeId(), option);
            <li class="row">
              <app-answer-mark [index]="option.index" />
              <span class="strong grow verbatim">{{
                key | translate | orStored: key : option.text
              }}</span>
            </li>
          }
        </ul>
        @if (picked(); as picked) {
          <p class="small">{{ 'result.youPicked' | translate: { list: picked } }}</p>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .row {
      flex-wrap: nowrap;
    }
  `,
})
export class ChoiceCorrect {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly solution = input<Block>();
  readonly answer = input<unknown>();

  private readonly language = inject(TranslateService).currentLang;
  protected readonly optionKey = optionKey;
  private readonly all = computed(() =>
    options(this.definition()).map((option, index) => ({ ...option, index })),
  );
  protected readonly right = computed(() => {
    const ids = correct(this.solution()) ?? [];
    return this.all().filter((option) => ids.includes(option.id));
  });
  /** The letters of what was picked, where there were several to pick. */
  protected readonly picked = computed(() => {
    const ids = selected(this.answer());
    if (!this.definition()['multiple'] || !ids.length) {
      return null;
    }
    const letters = this.all()
      .filter((option) => ids.includes(option.id))
      .map((option) => 'ABCDEF'.charAt(option.index));
    return new Intl.ListFormat(this.language() ?? 'en').format(letters);
  });
}
