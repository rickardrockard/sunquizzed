import { Component, computed, input } from '@angular/core';

const LETTERS = 'ABCDEFGHIJKL';

/**
 * The letter that names an answer, the same on the phone, the host's screen and in the editor.
 * The letter is the signal; the tint behind it only helps to find it again.
 */
@Component({
  selector: 'app-answer-mark',
  template: `{{ letter() }}`,
  // Six tints, then over again: the letter tells them apart.
  host: { '[attr.data-mark]': '(index() % 6) + 1' },
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 2.25em;
      height: 2.25em;
      border-radius: var(--radius-mark);
      background: var(--mark-tint);
      color: var(--color-ink);
      font-family: var(--font-display);
      font-weight: var(--font-weight-display);
    }

    :host([data-mark='1']) {
      --mark-tint: var(--color-mark-1);
    }
    :host([data-mark='2']) {
      --mark-tint: var(--color-mark-2);
    }
    :host([data-mark='3']) {
      --mark-tint: var(--color-mark-3);
    }
    :host([data-mark='4']) {
      --mark-tint: var(--color-mark-4);
    }
    :host([data-mark='5']) {
      --mark-tint: var(--color-mark-5);
    }
    :host([data-mark='6']) {
      --mark-tint: var(--color-mark-6);
    }
  `,
})
export class AnswerMark {
  /** The answer's place in the question, from 0. */
  readonly index = input.required<number>();
  protected readonly letter = computed(() => LETTERS.charAt(this.index()));
}
