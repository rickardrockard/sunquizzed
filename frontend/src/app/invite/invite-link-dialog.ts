import { Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SETTLE } from '../game/settle';
import { When } from '../history/when';
import { joinAddress } from '../host/address';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { InviteLink } from './invite-link';
import en from './link-texts.en.json';

/** A new invite link, which is shown this once: the administrator's, or a user's own. */
@Component({
  selector: 'app-invite-link-dialog',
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
          {{ 'inviteLink.titleFor' | translate: { email: email } }}
        </h2>
      } @else {
        <h2 id="invite-link">{{ 'inviteLink.title' | translate }}</h2>
      }
      <p class="link address" tabindex="-1" data-first-focus>{{ url() }}</p>
      <div class="banner">
        <app-icon name="alert" />
        <p>{{ warning() | translate }}</p>
      </div>
      @if (localOnly()) {
        <div class="banner">
          <app-icon name="alert" />
          <p>{{ 'inviteLink.localOnly' | translate }}</p>
        </div>
      }
      <p>{{ 'inviteLink.text' | translate: { time: (link().expiresAt | when) } }}</p>
      <div class="row">
        @if (canCopy) {
          <button type="button" class="button" (click)="copy()">
            {{ 'inviteLink.copy' | translate }}
          </button>
        }
        @if (canShare) {
          <button type="button" class="button" (click)="settled($event) && share()">
            {{ 'inviteLink.share' | translate }}
          </button>
        }
        <button type="button" class="button primary" (click)="settled($event) && dialog.close()">
          {{ 'inviteLink.done' | translate }}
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
export class InviteLinkDialog {
  readonly link = input.required<InviteLink>();
  readonly email = input<string>();
  /** Where players open the app, if that is set up; otherwise the address of this page. */
  readonly publicUrl = input<string>();
  /** Translation key: what to do about a lost link. */
  readonly warning = input('inviteLink.warning');
  readonly closed = output();

  private readonly address = computed(() => joinAddress(this.publicUrl(), location.origin));
  protected readonly url = computed(() => `${this.address().origin}/invite#${this.link().token}`);
  protected readonly localOnly = computed(() => this.address().localOnly);
  /** Only on https and on this computer does a browser let a page copy. */
  protected readonly canCopy = !!navigator.clipboard;
  /** Only some browsers can hand a link to another app. */
  protected readonly canShare = !!navigator.share;
  /** Translation key. */
  protected readonly notice = signal<string | null>(null);

  private readonly shown = performance.now();
  /** It has just appeared: a tap or Escape was not meant for it. */
  protected readonly arriving = signal(true);

  constructor() {
    inject(TranslateService).setTranslation('en', en, true);
    setTimeout(() => this.arriving.set(false), SETTLE);
  }

  protected settled(event: MouseEvent): boolean {
    // A press by keyboard counts no clicks.
    return !(event.detail > 0 && performance.now() - this.shown < SETTLE);
  }

  protected copy(): void {
    navigator.clipboard.writeText(this.url()).then(
      () => this.notice.set('inviteLink.copied'),
      () => this.notice.set('inviteLink.notCopied'),
    );
  }

  protected share(): void {
    navigator.share({ url: this.url() }).catch((error: unknown) => {
      // Closed without choosing: nothing has gone wrong.
      if ((error as Error)?.name !== 'AbortError') {
        this.notice.set('inviteLink.notShared');
      }
    });
  }
}
