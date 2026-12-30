import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';

/** Where a clue is to come: its number, in the room that is kept for it. */
@Component({
  selector: 'app-design-soon',
  imports: [Icon, TranslatePipe],
  template: `<app-icon name="clock" />&ngsp;{{ 'clue.soon' | translate: { step: step() } }}`,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
      width: 100%;
      min-height: inherit;
      border: var(--border-width-strong) dashed var(--color-edge);
      border-radius: var(--radius-medium);
      color: var(--color-ink-soft);
    }
  `,
})
export class DesignSoon {
  readonly step = input.required<number>();
}
