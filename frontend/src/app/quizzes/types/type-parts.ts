import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { QuestionType } from '../quiz-api';
import { shapeParts } from '../studio/model';

/** What a question type is made of, in the reader's language. */
@Component({
  selector: 'app-type-parts',
  imports: [TranslatePipe],
  template: `
    <ul>
      @for (part of parts(); track $index) {
        <li>{{ part.key | translate: part.params }}</li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    li {
      list-style: disc inside;
    }
  `,
})
export class TypeParts {
  readonly type = input.required<Pick<QuestionType, 'design'>>();

  protected readonly parts = computed(() =>
    shapeParts(this.type().design).map(({ key, count }) => ({
      key: `studio.shape.${key}${count === 1 ? '' : 's'}`,
      params: { count },
    })),
  );
}
