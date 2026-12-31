import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';

/** Locks the game to newcomers, or lets them in again. Both names have their room: no size changes. */
@Component({
  selector: 'app-lock-button',
  imports: [Icon, TranslatePipe],
  template: `
    <button
      type="button"
      class="button lock"
      [class.quiet]="quiet()"
      [attr.aria-disabled]="locking()"
      (click)="toggled.emit()"
    >
      <span class="names">
        <span [class.unseen]="locked()">
          <app-icon name="unlock" />{{ 'host.lock' | translate }}
        </span>
        <span [class.unseen]="!locked()">
          <app-icon name="lock" />{{ 'host.unlock' | translate }}
        </span>
      </span>
    </button>
  `,
  styles: `
    :host {
      display: contents;
    }
    .quiet {
      color: var(--color-ink-soft);
      font-weight: var(--font-weight-normal);
    }
    .names {
      display: grid;
    }
    .names > * {
      grid-area: 1 / 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
    }
  `,
})
export class LockButton {
  readonly locked = input<boolean>();
  readonly locking = input.required<boolean>();
  readonly quiet = input(false);
  readonly toggled = output();
}
