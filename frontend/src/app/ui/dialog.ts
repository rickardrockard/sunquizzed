import {
  Component,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { AccountGuard } from '../account/account-guard';

/**
 * A modal dialog, open for as long as it is in the page. The browser keeps the focus inside, closes
 * it on Escape and gives the focus back. Close it with `close()`, then remove it on `closed`.
 *
 * The first control gets the focus, or what is marked `data-first-focus`.
 */
@Component({
  selector: 'app-dialog',
  template: `
    <dialog
      #dialog
      class="card"
      [class.tall]="tall()"
      [class.top]="top()"
      [attr.aria-labelledby]="labelledBy()"
      [attr.closedby]="keepOpen() ? 'none' : null"
      (cancel)="keep($event)"
      (close)="left()"
    >
      <div class="stack"><ng-content /></div>
    </dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    dialog {
      width: min(40em, calc(100vw - 2 * var(--space-3)));
      max-width: none;
      padding: min(var(--space-5), 5vw);
      max-height: calc(100dvh - 2 * var(--space-3));
      overflow: auto;
      color: var(--color-ink);
      box-shadow: var(--shadow-raised);
    }
    /* Held by its top edge: what comes and goes further down moves nothing above it. */
    dialog.top {
      margin-block: var(--space-3) auto;
    }
    /* As high as the window allows, whatever is in it: what it holds then never moves it. */
    dialog.tall {
      width: min(60rem, calc(100vw - 2 * var(--space-3)));
      height: min(48rem, calc(100dvh - 2 * var(--space-3)));
    }
    dialog.tall[open] {
      display: flex;
      flex-direction: column;
    }
    .tall > .stack {
      flex: 1;
      min-height: 0;
      gap: var(--space-2);
    }
    @media (max-height: 30em) {
      dialog.tall {
        padding-block: var(--space-2);
      }
    }
    dialog::backdrop {
      background: color-mix(in srgb, var(--color-ink) 45%, transparent);
    }
  `,
  // On the element around the dialog, which the key passes on its way.
  host: { '(keydown.escape)': 'keep($event)' },
})
export class Dialog {
  readonly labelledBy = input.required<string>();
  /** For a list: of one size from the start. */
  readonly tall = input(false);
  /** For a form that grows and shrinks. */
  readonly top = input(false);
  /**
   * While something is under way whose answer must not be lost, or has just arrived: Escape and the
   * like do nothing. `close()` still closes.
   */
  readonly keepOpen = input(false);
  readonly closed = output();
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly guard = inject(AccountGuard, { optional: true });
  /** Closed only while the page around it is hidden. */
  private suspended = false;
  /** Closed by `close()`, not by the browser. */
  private meant = false;

  constructor() {
    // Hidden with its page, an open modal dialog would still keep every press from what took the
    // page's place, such as the way to log in again. It comes back as it was.
    effect(() => {
      const away = !!this.guard?.away();
      const dialog = this.dialog().nativeElement;
      if (away && dialog.open) {
        this.suspended = true;
        dialog.close();
      } else if (!away && this.suspended) {
        this.suspended = false;
        dialog.showModal();
      }
    });
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-first-focus]')?.focus();
    });
  }

  protected keep(event: Event): void {
    if (this.keepOpen()) {
      event.preventDefault();
    }
  }

  protected left(): void {
    if (this.suspended) {
      return;
    }
    // A browser may close it all the same, such as at a second press on Escape.
    if (this.keepOpen() && !this.meant) {
      this.dialog().nativeElement.showModal();
    } else {
      this.closed.emit();
    }
  }

  close(): void {
    this.meant = true;
    this.dialog().nativeElement.close();
  }
}
