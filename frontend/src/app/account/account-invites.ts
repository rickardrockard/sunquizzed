import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { toProblem } from '../api/problem';
import { When } from '../history/when';
import { InviteLink } from '../invite/invite-link';
import { InviteLinkDialog } from '../invite/invite-link-dialog';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { Accounts } from './accounts';
import { InvitesApi, OwnInvites } from './invites-api';

interface Row {
  id: string;
  expiresAt: string;
  /** Why it no longer works. The row keeps its place, so that nothing below moves up. */
  outcome?: 'cancelled' | 'ended';
}

/** Why something did not work out, for the page to say where nothing is moved by it. */
export interface InviteFailure {
  key: string;
  login: boolean;
  outcomeUnknown: boolean;
}

/**
 * The invites that a user hands out. Nothing at all is shown to one who has none left and none in
 * use, nor before the server has said.
 */
@Component({
  selector: 'app-account-invites',
  imports: [Dialog, Icon, InviteLinkDialog, TranslatePipe, When],
  template: `
    @if (view(); as view) {
      <section class="card stack" aria-labelledby="my-invites">
        <h2 id="my-invites">{{ 'myInvites.title' | translate }}</h2>
        <p>{{ 'myInvites.text' | translate }}</p>
        <p class="strong" role="status">
          {{ (view.left ? 'myInvites.left' : 'myInvites.none') | translate: { count: view.left } }}
        </p>
        <!-- Above the list, which grows: it stays where it is. -->
        <button
          type="button"
          class="button primary wide make"
          [attr.aria-disabled]="!view.left || busy()"
          (click)="make()"
        >
          {{ 'myInvites.make' | translate }}
        </button>
        <ul class="stack tight">
          @for (row of view.rows; track row.id) {
            <li class="stack tight" [attr.data-invite]="row.id">
              <p>{{ 'myInvites.validUntil' | translate: { time: (row.expiresAt | when) } }}</p>
              <div class="actions">
                <button
                  type="button"
                  class="button wide"
                  [class.unseen]="row.outcome"
                  [attr.aria-label]="
                    'myInvites.cancelNamed' | translate: { time: (row.expiresAt | when) }
                  "
                  [attr.aria-disabled]="busy()"
                  (click)="ask(row.id)"
                >
                  <app-icon name="trash" />{{ 'myInvites.cancel' | translate }}
                </button>
                @if (row.outcome) {
                  <p class="outcome" tabindex="-1">
                    <app-icon name="cross" />{{
                      (row.outcome === 'cancelled' ? 'myInvites.cancelled' : 'myInvites.ended')
                        | translate
                    }}
                  </p>
                }
              </div>
            </li>
          }
        </ul>
      </section>
    }

    @if (asked(); as id) {
      <app-dialog #dialog labelledBy="cancel-invite" (closed)="asked.set(null)">
        <h2 id="cancel-invite">{{ 'myInvites.cancelTitle' | translate }}</h2>
        <p>{{ 'myInvites.cancelText' | translate }}</p>
        <div class="row">
          <button type="button" class="button" data-first-focus (click)="dialog.close()">
            {{ 'myInvites.keep' | translate }}
          </button>
          <button type="button" class="button primary" (click)="dialog.close(); cancel(id)">
            {{ 'myInvites.cancelYes' | translate }}
          </button>
        </div>
      </app-dialog>
    }
    @if (shown(); as link) {
      <app-invite-link-dialog
        [link]="link"
        [publicUrl]="view()?.publicUrl"
        warning="myInvites.warning"
        (closed)="shown.set(null)"
      />
    }
  `,
  styles: `
    li {
      padding-block-start: var(--space-3);
      border-block-start: var(--border-width) solid var(--color-line);
    }
    .actions {
      position: relative;
    }
    .outcome {
      position: absolute;
      inset: 0 0 auto;
      display: flex;
      gap: var(--space-2);
      align-items: center;
      min-height: var(--size-target);
      font-weight: var(--font-weight-strong);
    }
  `,
  host: {
    '(window:online)': 'load()',
    '(window:focus)': 'load()',
    '(document:visibilitychange)': 'look()',
  },
})
export class AccountInvites {
  readonly failed = output<InviteFailure | null>();

  private readonly api = inject(InvitesApi);
  private readonly accounts = inject(Accounts);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private asking: Subscription | null = null;
  protected readonly view = signal<{ left: number; publicUrl?: string; rows: Row[] } | null>(null);
  protected readonly busy = signal(false);
  /** The invite that is about to be cancelled, if the user says so. */
  protected readonly asked = signal<string | null>(null);
  protected readonly shown = signal<InviteLink | null>(null);

  constructor() {
    this.load();
  }

  protected look(): void {
    if (document.visibilityState === 'visible') {
      this.load();
    }
  }

  /**
   * A failure says nothing: whether this user has invites at all is then not known, or what is shown
   * stays. It is asked again when the page is back in view or online.
   */
  protected load(): void {
    this.asking?.unsubscribe();
    this.asking = this.api
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (now) => this.show(now), error: () => undefined });
  }

  private show({ left, publicUrl, invites }: OwnInvites): void {
    const before = this.view();
    if (!before && !left && !invites.length) {
      return;
    }
    const working = new Set(invites.map(({ id }) => id));
    const rows: Row[] = (before?.rows ?? []).map((row) =>
      row.outcome || working.has(row.id) ? row : { ...row, outcome: 'ended' },
    );
    const listed = new Set(rows.map(({ id }) => id));
    rows.push(...invites.filter(({ id }) => !listed.has(id)));
    this.view.set({ left, publicUrl, rows });
  }

  protected make(): void {
    if (this.busy() || !this.view()?.left) {
      return;
    }
    this.begin();
    this.api
      .make()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (link) => {
          this.busy.set(false);
          this.shown.set(link);
          this.load();
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  protected ask(id: string): void {
    if (!this.busy()) {
      this.asked.set(id);
    }
  }

  protected cancel(id: string): void {
    if (this.busy()) {
      return;
    }
    this.begin();
    this.api
      .cancel(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.done(id, 'cancelled'),
        error: (error: unknown) => {
          if (codeOf(error) === 'invite_not_found') {
            this.failed.emit({ key: 'myInvites.gone', login: false, outcomeUnknown: false });
            this.done(id, 'ended');
          } else {
            this.fail(error);
          }
        },
      });
  }

  private done(id: string, outcome: 'cancelled' | 'ended'): void {
    this.busy.set(false);
    this.view.update(
      (view) =>
        view && {
          ...view,
          rows: view.rows.map((row) => (row.id === id ? { ...row, outcome } : row)),
        },
    );
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`[data-invite="${CSS.escape(id)}"] .outcome`)
          ?.focus(),
      { injector: this.injector },
    );
    this.load();
  }

  private begin(): void {
    this.busy.set(true);
    this.failed.emit(null);
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    const code = codeOf(error);
    const problem = toProblem(error);
    const none = code === 'no_invites_left';
    this.failed.emit({
      key: none ? 'myInvites.none' : problem.key,
      login: code === 'login_required',
      outcomeUnknown: !none && problem.outcomeUnknown,
    });
    if (code === 'login_required') {
      this.accounts.refresh();
    }
    // It may have been done, or things are not as they were.
    this.load();
  }
}

function codeOf(error: unknown): unknown {
  return (error as { error?: { code?: unknown } } | null)?.error?.code;
}
