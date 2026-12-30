import { Component, computed, input } from '@angular/core';
import { Block } from '../game-state';

/** Text of a question, as the host wrote it. It stands inside the question's heading. */
@Component({
  selector: 'app-live-text',
  template: `<span class="verbatim">{{ text() }}</span>`,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class LiveText {
  readonly value = input.required<Block>();
  protected readonly text = computed(() => String(this.value()['text'] ?? ''));
}
