import { Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { SETTLE } from '../game/settle';
import { When } from '../history/when';
import { joinAddress } from '../host/address';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { InviteLink } from './admin-api';

/** A new invite link, which is shown this once. */
@Component({
  selector: 'app-admin-invite-link',
  imports: [Dialog, Icon, TranslatePipe, When],
  template: `
    <app-dialog
      #dialog
      labelledBy="invite-link"
      [top]="true"
      [keepOpen]="arriving()"
      (closed)="closed.emit()"
    >
      @if (email(); as email) {
        <h2 id="invite-link" class="address">
          {{ 'admin.link.titleFor' | translate: { email: email } }}
        </h2>
      } @else {
        <h2 id="invite-link">{{ 'admin.link.title' | translate }}</h2>
      }
      <p class="link address" tabindex="-1" data-first-focus>{{ url() }}</p>
      <div class="banner">
        <app-icon name="alert" />
        <p>{{ 'admin.link.warning' | translate }}</p>
      </div>
      @if (localOnly()) {
        <div class="banner">
          <app-icon name="alert" />
          <p>{{ 'admin.link.localOnly' | translate }}</p>
        </div>
      }
      <p>{{ 'admin.link.text' | translate: { time: (link().expiresAt | when) } }}</p>
      <div class="row">
        @if (canCopy) {
          <button type="button" class="button" (click)="copy()">
            {{ 'admin.password.copy' | translate }}
          </button>
        }
        <button type="button" class="button primary" (click)="settled($event) && dialog.close()">
          {{ 'admin.password.done' | translate }}
        </button>
      </div>
      <!-- Under the buttons: what appears must not move the one just pressed. -->
      <p class="soft" role="status">
        @if (notice(); as notice) {
          {{ notice | translate }}
        }
      </p>
    </app-dialog>
  `,
  styles: `
    .address {
      overflow-wrap: anywhere;
    }
    /* Copied, or selected by hand: apart and whole. */
    .link {
      padding: var(--space-4);
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-medium);
      user-select: all;
    }
    [role='status']:empty {
      position: absolute;
    }
  `,
})
export class AdminInviteLink {
  readonly link = input.required<InviteLink>();
  readonly email = input<string>();
  /** Where players open the app, if that is set up; otherwise the address of this page. */
  readonly publicUrl = input<string>();
  readonly closed = output();

  private readonly address = computed(() => joinAddress(this.publicUrl(), location.origin));
  protected readonly url = computed(() => `${this.address().origin}/invite#${this.link().token}`);
  protected readonly localOnly = computed(() => this.address().localOnly);
  /** Only on https and on this computer does a browser let a page copy. */
  protected readonly canCopy = !!navigator.clipboard;
  /** Translation key. */
  protected readonly notice = signal<string | null>(null);

  private readonly shown = performance.now();
  /** It has just appeared: a tap or Escape was not meant for it. */
  protected readonly arriving = signal(true);

  constructor() {
    setTimeout(() => this.arriving.set(false), SETTLE);
  }

  protected settled(event: MouseEvent): boolean {
    // A press by keyboard counts no clicks.
    return !(event.detail > 0 && performance.now() - this.shown < SETTLE);
  }

  protected copy(): void {
    navigator.clipboard.writeText(this.url()).then(
      () => this.notice.set('admin.password.copied'),
      () => this.notice.set('admin.password.notCopied'),
    );
  }
}
