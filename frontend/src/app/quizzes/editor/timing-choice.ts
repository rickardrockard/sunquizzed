import { Component, computed, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { TIMINGS, Timing } from '../../game/game-state';
import { Help } from '../../help/help';

/** What a new question is worth: the quiz's timing decides, not the question's own. */
export const defaultPoints = (quizTiming: Timing) => (quizTiming === 'speed' ? 1000 : 1);

/**
 * How a question is timed, or a whole quiz. Every choice is written out, also the long ones: a
 * list that drops down would cut them off on a phone.
 */
@Component({
  selector: 'app-timing-choice',
  imports: [Help, FormField, TranslatePipe],
  template: `
    <div class="with-help">
      <fieldset>
        <legend class="label" [class.visually-hidden]="headed()">{{ legend() | translate }}</legend>
        @for (choice of choices(); track choice) {
          <label class="check">
            <input type="radio" [value]="choice" [formField]="field()" />
            <span>
              @if (choice === 'quiz') {
                {{
                  'editor.timingQuiz'
                    | translate: { timing: ('editor.timing.' + quizTiming() | translate) }
                }}
              } @else {
                {{ 'editor.timing.' + choice | translate }}
              }
            </span>
          </label>
        }
      </fieldset>
      @if (!headed()) {
        <app-help topic="timing" />
      }
    </div>
  `,
  styles: `
    fieldset {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      min-width: 0;
      margin: 0;
      border: 0;
      padding: 0;
    }
    .with-help {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: var(--space-2);
    }
    legend {
      padding: 0;
    }
  `,
})
export class TimingChoice {
  readonly field = input.required<FieldTree<string>>();
  /** The key of what the choice is called. */
  readonly legend = input.required<string>();
  /** A heading above says the same: the legend is then only read. */
  readonly headed = input(false);
  /** For a question: the quiz's timing, which it may follow. Null for the quiz itself. */
  readonly quizTiming = input<Timing | null>(null);

  protected readonly choices = computed(() =>
    this.quizTiming() === null ? TIMINGS : (['quiz', ...TIMINGS] as const),
  );
}
