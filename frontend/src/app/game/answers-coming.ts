import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Timeline } from './timeline';

/** Stands where the options will appear, while the question is read, and shows how long that is. */
@Component({
  selector: 'app-answers-coming',
  imports: [Timeline, TranslatePipe],
  template: `
    <app-timeline [limit]="time()" [filling]="true" />
    <p>{{ 'game.answersComing' | translate }}</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-3);
      padding-block: var(--space-5);
      color: var(--color-ink-soft);
      text-align: center;
    }
  `,
})
export class AnswersComing {
  /** The question's time to read, in milliseconds. */
  readonly time = input.required<number>();
}
