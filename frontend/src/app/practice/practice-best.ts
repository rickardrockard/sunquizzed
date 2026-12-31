import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Best } from './practice-api';

/** The best result of practising one quiz, in the list of quizzes. */
@Component({
  selector: 'app-practice-best',
  imports: [TranslatePipe],
  // The line is there without a result too: nothing moves when the results come.
  template: `<p class="soft small">
    @if (found(); as found) {
      {{ 'practice.listBest' | translate: { right: found.right, parts: found.parts } }}
    } @else {
      &nbsp;
    }
  </p>`,
  styles: `
    :host {
      display: block;
    }
    p {
      margin: 0;
    }
  `,
})
export class PracticeBest {
  readonly best = input.required<Best[]>();
  readonly quizId = input<string>();
  readonly readyId = input<string>();
  readonly smallIslands = input(true);

  protected readonly found = computed(() => {
    const quizId = this.quizId();
    return this.best().find((each) =>
      quizId
        ? each.quizId === quizId
        : each.readyId === this.readyId() && !!each.smallIslands === this.smallIslands(),
    );
  });
}
