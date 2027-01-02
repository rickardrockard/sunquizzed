import { Component, computed, input } from '@angular/core';

/** Up to here there is one segment for each question; more would not fit a phone. */
const SEGMENTS = 20;

/** How far into the quiz. It only decorates: the question's number is said beside it. */
@Component({
  selector: 'app-steps',
  template: `
    @for (step of steps(); track $index) {
      <i [class]="step"></i>
    } @empty {
      <b><i class="done" [style.width.%]="(current() / count()) * 100"></i></b>
    }
  `,
  // Before the first question, as on a page there, nothing is filled: the room stays.
  host: { 'aria-hidden': 'true', '[class.unseen]': 'current() === 0' },
  styles: `
    :host {
      display: flex;
      gap: var(--space-1);
      /* Room for the outline of the current one. */
      padding-block: 2px;
    }
    i,
    b {
      flex: 1;
      height: 0.375rem;
      border-radius: var(--radius-pill);
      background: var(--color-sunken);
    }
    b {
      display: flex;
    }
    b > i {
      flex: none;
    }
    i.done,
    i.now {
      background: var(--color-accent);
    }
    i.now {
      outline: 2px solid var(--color-accent);
    }
  `,
})
export class Steps {
  /** The current question, from 1. */
  readonly current = input.required<number>();
  readonly count = input.required<number>();
  /** Whether the current question is over. */
  readonly over = input(false);

  protected readonly steps = computed(() => {
    const count = this.count();
    if (count > SEGMENTS) {
      return [];
    }
    const done = this.over() ? this.current() : this.current() - 1;
    return Array.from({ length: count }, (_, index) =>
      index < done ? 'done' : index === this.current() - 1 ? 'now' : '',
    );
  });
}
