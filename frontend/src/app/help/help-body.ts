import { Component, input } from '@angular/core';
import { HelpText } from './help-texts';

/** One help text, in the dialog and in the manual. */
@Component({
  selector: 'app-help-body',
  template: `
    @for (part of text().text; track $index) {
      @if (isList(part)) {
        <ul>
          @for (point of part; track $index) {
            <li>{{ point }}</li>
          }
        </ul>
      } @else {
        <p>{{ part }}</p>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      overflow-wrap: break-word;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      margin: 0;
      padding-inline-start: 1.25em;
    }
    li {
      list-style: disc;
    }
  `,
})
export class HelpBody {
  readonly text = input.required<HelpText>();
  protected readonly isList = Array.isArray;
}
