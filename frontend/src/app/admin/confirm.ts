import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { SETTLE } from '../game/settle';

/**
 * The two answers to "really?". Cancel has the focus. The other takes no press from a pointer for a
 * moment: the second of two quick taps was not meant for it.
 */
@Component({
  selector: 'app-confirm',
  imports: [TranslatePipe],
  template: `
    <div class="row">
      <button type="button" class="button cancel" (click)="cancelled.emit()" data-first-focus>
        {{ no() | translate }}
      </button>
      <button
        type="button"
        class="button yes"
        [attr.aria-disabled]="busy()"
        (click)="confirm($event)"
      >
        {{ yes() | translate }}
      </button>
    </div>
  `,
})
export class Confirm {
  /** Translation key of the button that does it. */
  readonly yes = input.required<string>();
  /** Translation key of the button that does not. */
  readonly no = input('admin.cancel');
  readonly busy = input(false);
  readonly cancelled = output();
  readonly confirmed = output();

  private readonly shown = performance.now();

  protected confirm(event: MouseEvent): void {
    // A press by keyboard counts no clicks.
    const tooSoon = event.detail > 0 && performance.now() - this.shown < SETTLE;
    if (!tooSoon && !this.busy()) {
      this.confirmed.emit();
    }
  }
}
