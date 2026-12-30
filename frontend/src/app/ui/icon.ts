import { Component, input } from '@angular/core';

/**
 * A symbol of `public/icons.svg`, in the colour of the text unless it has its own. It only decorates: the text beside it,
 * or the name of the control around it, says what it means.
 */
@Component({
  selector: 'app-icon',
  template: `<svg><use [attr.href]="'#' + name()" /></svg>`,
  host: { class: 'icon', 'aria-hidden': 'true' },
})
export class Icon {
  readonly name = input.required<string>();
}
