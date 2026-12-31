import { Component, computed, input } from '@angular/core';

/**
 * An email address. Where it does not fit on one line, it is broken before the @ or a dot rather
 * than inside a word. The text is the address and nothing else, also when copied.
 */
@Component({
  selector: 'app-address',
  // Not a space may come between the parts.
  template: `<!-- prettier-ignore -->
    @for (part of parts(); track $index) {@if ($index) {<wbr />}{{ part }}}`,
  styles: `
    :host {
      /* A part that is wider than the line is still broken. */
      overflow-wrap: anywhere;
    }
  `,
})
export class Address {
  readonly address = input.required<string>();
  protected readonly parts = computed(() => this.address().split(/(?=[@.])/));
}
