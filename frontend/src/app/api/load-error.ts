import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { toProblem } from './problem';

/** Something could not be fetched; says why and offers to try again. */
@Component({
  selector: 'app-load-error',
  imports: [Icon, TranslatePipe],
  template: `
    <div class="banner error">
      <app-icon name="alert" />
      <div class="stack tight">
        <h2>{{ 'errors.title' | translate }}</h2>
        <p>{{ problem().key | translate }}</p>
        @if (problem().code !== 'quiz_not_found') {
          <button type="button" class="button" (click)="retry.emit()">
            {{ 'errors.retry' | translate }}
          </button>
        }
      </div>
    </div>
  `,
  styles: `
    h2 {
      font-family: var(--font-body);
      font-weight: var(--font-weight-strong);
      font-size: var(--text-body);
    }
  `,
})
export class LoadError {
  readonly error = input.required<unknown>();
  readonly retry = output();
  /** A quiz was asked for by the id in the address: a malformed id means there is none. */
  readonly quizById = input(false);
  protected readonly problem = computed(() => {
    const problem = toProblem(this.error());
    return this.quizById() && problem.code === 'malformed_request'
      ? { ...problem, code: 'quiz_not_found', key: 'errors.quiz_not_found' }
      : problem;
  });
}
