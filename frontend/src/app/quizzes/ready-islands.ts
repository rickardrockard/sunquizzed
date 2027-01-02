import { Component, computed, input, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ReadyQuiz } from './ready-api';

/** How many a ready-made quiz asks for, and the switch of its small island countries. */
@Component({
  selector: 'app-ready-islands',
  imports: [TranslatePipe],
  template: `
    <p class="soft small">
      {{
        (named() ? 'quizzes.ready.parts' : 'quizzes.ready.questions')
          | translate: { count: count() }
      }}
    </p>
    @if (quiz().partsWithoutSmallIslands !== undefined) {
      <label class="check">
        <input
          type="checkbox"
          role="switch"
          [attr.aria-label]="'quizzes.ready.smallIslandsNamed' | translate: { title: quiz().title }"
          [checked]="smallIslands()"
          (change)="smallIslands.set(!smallIslands())"
        />
        {{ 'quizzes.ready.smallIslands' | translate }}
      </label>
    }
  `,
})
export class ReadyIslands {
  readonly quiz = input.required<ReadyQuiz>();
  readonly smallIslands = model(true);
  /** Whether there are more things to name than questions: otherwise each is one question. */
  protected readonly named = computed(() => this.quiz().parts !== this.quiz().questionCount);
  protected readonly count = computed(() => {
    const { parts, partsWithoutSmallIslands } = this.quiz();
    return this.smallIslands() ? parts : (partsWithoutSmallIslands ?? parts);
  });
}
