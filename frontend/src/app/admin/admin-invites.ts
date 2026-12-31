import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { LoadError } from '../api/load-error';
import { When } from '../history/when';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { InviteLink } from '../invite/invite-link';
import { InviteLinkDialog } from '../invite/invite-link-dialog';
import { AdminApi, Invite, MAX_REMOVED, adminProblem } from './admin-api';
import { AdminInviteForm } from './admin-invite-form';
import { AdminPanel } from './admin-panel';
import { Address } from './address';
import { Confirm } from './confirm';

type Outcome = 'refused' | 'removed' | 'gone';

const OUTCOMES: Record<Outcome, string> = {
  refused: 'admin.requests.refused',
  removed: 'admin.invites.removed',
  gone: 'admin.invites.gone',
};

interface Row {
  invite: Invite;
  /** Which list it is in: where it was when the lists were made. */
  list: 'requests' | 'invites';
  outcome?: Outcome;
}

/** What is asked before it is done. */
interface Question {
  kind: 'refuse' | 'remove' | 'link';
  /** As they were when it was asked: a list asked for anew meanwhile may lack them. */
  rows: Row[];
}

const QUESTIONS = {
  refuse: {
    title: 'admin.requests.refuseTitle',
    text: 'admin.requests.refuseText',
    yes: 'admin.requests.refuseYes',
  },
  remove: {
    title: 'admin.invites.removeTitle',
    text: 'admin.invites.removeText',
    yes: 'admin.invites.removeYes',
  },
  link: {
    title: 'admin.invites.linkTitle',
    text: 'admin.invites.linkText',
    yes: 'admin.invites.linkYes',
  },
};

/**
 * Requests for an invite, and invites. As in the list of users, a row keeps its place: an approved
 * request then offers what an invite does, and a refused or removed one says so.
 */
@Component({
  selector: 'app-admin-invites',
  imports: [
    Address,
    AdminInviteForm,
    Confirm,
    Dialog,
    Icon,
    InviteLinkDialog,
    LoadError,
    TranslatePipe,
    When,
  ],
  template: `
    @if (rows() === null) {
      @if (error(); as error) {
        <app-load-error role="alert" [error]="error" (retry)="load()" />
      } @else {
        <p class="soft">{{ 'admin.requests.loading' | translate }}</p>
      }
    } @else {
      <section class="stack" aria-labelledby="requests-heading">
        <h2 id="requests-heading">{{ 'admin.requests.title' | translate }}</h2>
        @if (requests().length) {
          <div class="stack tight">
            <label class="check">
              <input
                type="checkbox"
                [checked]="picked().length > 0 && picked().length === waiting().length"
                [indeterminate]="picked().length > 0 && picked().length < waiting().length"
                [disabled]="!waiting().length"
                (change)="selectAll($any($event.target).checked)"
              />
              <span>{{ 'admin.requests.selectAll' | translate }}</span>
            </label>
            <p class="soft small">
              {{ 'admin.requests.selected' | translate: { count: picked().length } }}
            </p>
            <button
              type="button"
              class="button bulk"
              [attr.aria-disabled]="!picked().length || panel.busy()"
              (click)="ask('refuse', picked())"
            >
              {{ 'admin.requests.refuseSelected' | translate }}
            </button>
          </div>
          <ul class="stack tight">
            @for (row of requests(); track row.invite.id) {
              <li class="card stack tight" [attr.data-invite]="row.invite.id">
                <h3>
                  <label class="check">
                    <input
                      type="checkbox"
                      [class.unseen]="!isWaiting(row)"
                      [disabled]="!isWaiting(row)"
                      [checked]="selected().has(row.invite.id) && isWaiting(row)"
                      (change)="select(row.invite.id, $any($event.target).checked)"
                    />
                    <app-address class="address" [address]="row.invite.email!" />
                  </label>
                </h3>
                <!-- One line before and after, so that approving moves nothing. -->
                <p class="soft small status" tabindex="-1">
                  @if (row.invite.expiresAt; as time) {
                    {{ 'admin.invites.validUntil' | translate: { time: (time | when) } }}
                  } @else {
                    {{
                      'admin.requests.requested'
                        | translate: { time: (row.invite.requestedAt! | when) }
                    }}
                  }
                </p>
                <!-- Its room is there from the start: the list of users may come later. -->
                <p class="tag small known" [class.unseen]="!known(row.invite)">
                  <app-icon name="alert" />{{ 'admin.requests.known' | translate }}
                </p>
                <div class="actions">
                  <div class="row" [class.unseen]="row.outcome">
                    @if (row.invite.expiresAt) {
                      <button
                        type="button"
                        class="button renew"
                        [attr.aria-label]="
                          'admin.invites.newLinkNamed' | translate: { name: row.invite.email }
                        "
                        [attr.aria-disabled]="panel.busy()"
                        (click)="ask('link', [row.invite.id])"
                      >
                        {{ 'admin.invites.newLink' | translate }}
                      </button>
                      <button
                        type="button"
                        class="button remove"
                        [attr.aria-label]="
                          'admin.invites.removeNamed' | translate: { name: row.invite.email }
                        "
                        [attr.aria-disabled]="panel.busy()"
                        (click)="ask('remove', [row.invite.id])"
                      >
                        <app-icon name="trash" />{{ 'admin.invites.remove' | translate }}
                      </button>
                    } @else {
                      <button
                        type="button"
                        class="button primary approve"
                        [attr.aria-label]="
                          'admin.requests.approveNamed' | translate: { name: row.invite.email }
                        "
                        [attr.aria-disabled]="panel.busy()"
                        (click)="makeLink(row.invite)"
                      >
                        <app-icon name="check" />{{ 'admin.requests.approve' | translate }}
                      </button>
                      <button
                        type="button"
                        class="button refuse"
                        [attr.aria-label]="
                          'admin.requests.refuseNamed' | translate: { name: row.invite.email }
                        "
                        [attr.aria-disabled]="panel.busy()"
                        (click)="ask('refuse', [row.invite.id])"
                      >
                        <app-icon name="cross" />{{ 'admin.requests.refuse' | translate }}
                      </button>
                    }
                  </div>
                  @if (row.outcome) {
                    <p class="outcome" tabindex="-1">
                      <app-icon name="cross" />{{ outcomes[row.outcome] | translate }}
                    </p>
                  }
                </div>
              </li>
            }
          </ul>
        } @else {
          <p class="soft">{{ 'admin.requests.none' | translate }}</p>
        }
      </section>

      <section class="stack" aria-labelledby="invites-heading">
        <h2 id="invites-heading">{{ 'admin.invites.title' | translate }}</h2>
        <p>{{ 'admin.invites.text' | translate }}</p>
        <app-admin-invite-form [busy]="panel.busy()" (make)="make($event)" />
        <ul class="stack tight">
          @for (row of invites(); track row.invite.id) {
            <li class="card stack tight" [attr.data-invite]="row.invite.id">
              <h3 class="address">
                @if (row.invite.from) {
                  {{ 'admin.invites.from' | translate: { name: makerOf(row.invite) } }}
                } @else {
                  @if (row.invite.email; as email) {
                    <app-address [address]="email" />
                  } @else {
                    {{ 'admin.invites.noAddress' | translate }}
                  }
                }
              </h3>
              <p class="soft small status" tabindex="-1">
                {{
                  'admin.invites.validUntil' | translate: { time: (row.invite.expiresAt! | when) }
                }}
              </p>
              <div class="actions">
                <div class="row" [class.unseen]="row.outcome">
                  @if (!row.invite.from) {
                    <button
                      type="button"
                      class="button renew"
                      [attr.aria-label]="
                        'admin.invites.newLinkNamed' | translate: { name: nameOf(row.invite) }
                      "
                      [attr.aria-disabled]="panel.busy()"
                      (click)="ask('link', [row.invite.id])"
                    >
                      {{ 'admin.invites.newLink' | translate }}
                    </button>
                  }
                  <button
                    type="button"
                    class="button remove"
                    [attr.aria-label]="
                      (row.invite.from
                        ? 'admin.invites.removeFromNamed'
                        : 'admin.invites.removeNamed'
                      )
                        | translate
                          : { name: row.invite.from ? makerOf(row.invite) : nameOf(row.invite) }
                    "
                    [attr.aria-disabled]="panel.busy()"
                    (click)="ask('remove', [row.invite.id])"
                  >
                    <app-icon name="trash" />{{ 'admin.invites.remove' | translate }}
                  </button>
                </div>
                @if (row.outcome) {
                  <p class="outcome" tabindex="-1">
                    <app-icon name="cross" />{{ outcomes[row.outcome] | translate }}
                  </p>
                }
              </div>
            </li>
          } @empty {
            <li class="soft">{{ 'admin.invites.none' | translate }}</li>
          }
        </ul>
      </section>
    }

    @if (question(); as question) {
      <app-dialog #dialog labelledBy="invite-question" (closed)="this.question.set(null)">
        <h2 id="invite-question">
          @if (fromOf(question); as maker) {
            {{ 'admin.invites.removeFromTitle' | translate: { name: maker } }}
          } @else {
            {{
              (question.rows.length === 1
                ? texts[question.kind].title
                : 'admin.requests.refuseMany'
              ) | translate: { name: namesOf(question.rows)[0], count: question.rows.length }
            }}
          }
        </h2>
        @if (question.rows.length > 1) {
          <ul class="names">
            @for (name of namesOf(question.rows); track $index) {
              <li class="address">{{ name }}</li>
            }
          </ul>
        }
        <p>
          {{
            (fromOf(question) ? 'admin.invites.removeFromText' : texts[question.kind].text)
              | translate
          }}
        </p>
        <app-confirm
          [yes]="texts[question.kind].yes"
          (cancelled)="dialog.close()"
          (confirmed)="dialog.close(); confirmed(question)"
        />
      </app-dialog>
    }
    @if (shown(); as shown) {
      <app-invite-link-dialog
        [link]="shown.link"
        [email]="shown.email"
        [publicUrl]="publicUrl()"
        (closed)="linkClosed(shown.row)"
      />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-5);
    }
    h3 {
      font-family: var(--font-body);
      font-size: var(--text-large);
    }
    /* An address is one long word. */
    .address {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    h2 {
      overflow-wrap: anywhere;
    }
    h3 .check {
      max-width: 100%;
    }
    .bulk {
      align-self: flex-start;
    }
    .tag {
      display: flex;
      gap: var(--space-2);
      align-items: center;
      font-weight: var(--font-weight-strong);
    }
    .actions {
      position: relative;
    }
    /* One row before and after an approval, whatever the buttons say: nothing below may move. */
    .actions .row {
      flex-wrap: nowrap;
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
    .names {
      max-height: 30dvh;
      overflow-y: auto;
    }
  `,
  host: { '(window:online)': 'recover()' },
})
export class AdminInvites {
  private readonly api = inject(AdminApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly translate = inject(TranslateService);
  protected readonly panel = inject(AdminPanel);
  protected readonly outcomes = OUTCOMES;
  protected readonly texts = QUESTIONS;
  private readonly form = viewChild(AdminInviteForm);

  private asked: Subscription | null = null;
  protected readonly rows = signal<Row[] | null>(null);
  protected readonly error = signal<unknown>(null);
  protected readonly requests = computed(
    () => this.rows()?.filter((row) => row.list === 'requests') ?? [],
  );
  protected readonly invites = computed(
    () => this.rows()?.filter((row) => row.list === 'invites') ?? [],
  );
  /** The requests that have not been dealt with. */
  protected readonly waiting = computed(() =>
    this.requests()
      .filter((row) => this.isWaiting(row))
      .map((row) => row.invite.id),
  );
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly picked = computed(() =>
    this.waiting().filter((id) => this.selected().has(id)),
  );
  protected readonly question = signal<Question | null>(null);
  /** The new link that is on the screen, and the row that it was made for, if for one. */
  protected readonly shown = signal<{ link: InviteLink; email?: string; row?: string } | null>(
    null,
  );
  protected readonly publicUrl = computed(() => {
    const view = this.panel.view();
    return view.kind === 'in' ? view.overview.publicUrl : undefined;
  });

  constructor() {
    // At first, and whenever the lists are asked for anew.
    effect(() => {
      this.panel.refreshed();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.asked?.unsubscribe();
    this.asked = this.api
      .invites()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invites) => {
          this.error.set(null);
          this.rows.set(
            invites.map((invite) => ({
              invite,
              list: invite.expiresAt ? 'invites' : 'requests',
            })),
          );
        },
        error: (error: unknown) => {
          if (this.panel.left(error)) {
            return;
          }
          this.error.set(error);
          // With a list on the screen, a box above it would move it: said in the bar below.
          if (this.rows() !== null) {
            this.panel.failed(error, { key: 'admin.stale' });
          }
        },
      });
  }

  protected recover(): void {
    if (this.error()) {
      this.load();
    }
  }

  protected isWaiting(row: Row): boolean {
    return !row.outcome && !row.invite.expiresAt;
  }

  /** Whether a user has the address of this request already, however it is written. */
  protected known({ email }: Invite): boolean {
    return !!email && this.panel.emails().has(email.toLowerCase());
  }

  protected nameOf(invite: Invite): string {
    if (invite.from) {
      return this.translate.instant('admin.invites.fromName', { name: this.makerOf(invite) });
    }
    return invite.email ?? this.translate.instant('admin.invites.noAddressName');
  }

  /** The name of the user who made it, as far as the list of users has said. */
  protected makerOf({ from }: Invite): string {
    return this.panel.names().get(from!) ?? this.translate.instant('admin.invites.fromUnknown');
  }

  /** Who made the invite that is asked about, if a user did. */
  protected fromOf({ rows: [{ invite }, ...more] }: Question): string | null {
    return !more.length && invite.from ? this.makerOf(invite) : null;
  }

  protected namesOf(rows: Row[]): string[] {
    return rows.map((row) => this.nameOf(row.invite));
  }

  protected select(id: string, on: boolean): void {
    this.selected.update((selected) => {
      const next = new Set(selected);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  protected selectAll(on: boolean): void {
    this.selected.set(new Set(on ? this.waiting() : []));
  }

  protected ask(kind: Question['kind'], ids: string[]): void {
    if (ids.length && !this.panel.busy()) {
      this.question.set({ kind, rows: ids.map((id) => this.row(id)) });
    }
  }

  protected confirmed({ kind, rows }: Question): void {
    if (kind === 'link') {
      this.makeLink(rows[0].invite);
    } else {
      this.remove(rows, kind === 'refuse' ? 'refused' : 'removed');
    }
  }

  /** Approves a request, or replaces an invite's link. */
  protected makeLink({ id, email }: Invite): void {
    if (this.panel.busy()) {
      return;
    }
    this.panel.begin();
    this.api
      .newLink(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (link) => {
          this.change([id], (row) => ({
            ...row,
            invite: { ...row.invite, expiresAt: link.expiresAt },
          }));
          this.shown.set({ link, email, row: id });
          this.finish();
        },
        error: (error: unknown) => {
          // Removed or run out meanwhile.
          if (adminProblem(error).code === 'invite_not_found') {
            this.change([id], (row) => ({ ...row, outcome: 'gone' }));
            this.focus(id, '.outcome');
          }
          this.panel.failed(error);
          this.finish();
        },
      });
  }

  protected make(email: string): void {
    if (this.panel.busy()) {
      return;
    }
    this.panel.begin();
    this.api
      .makeInvite(email)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (link) => {
          const invite = { id: link.id, email: email || undefined, expiresAt: link.expiresAt };
          // Last, as it runs out last.
          this.rows.update((rows) => rows && [...rows, { invite, list: 'invites' }]);
          this.form()?.reset();
          this.shown.set({ link, email: invite.email });
          this.finish();
        },
        error: (error: unknown) => {
          this.panel.failed(error);
          this.finish();
        },
      });
  }

  protected linkClosed(row: string | undefined): void {
    this.shown.set(null);
    // The button that was pressed may be gone.
    if (row) {
      this.focus(row, '.status');
    }
  }

  private remove(rows: Row[], outcome: 'refused' | 'removed'): void {
    if (this.panel.busy()) {
      return;
    }
    const ids = rows.map((row) => row.invite.id);
    const names = this.namesOf(rows);
    const { invite } = rows[0];
    const maker = invite.from ? this.makerOf(invite) : null;
    this.panel.begin();
    this.api
      .removeInvites(ids.slice(0, MAX_REMOVED))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.change(ids, (row) => ({ ...row, outcome }));
          const one =
            outcome === 'refused' ? 'admin.requests.refusedOne' : 'admin.invites.removedOne';
          this.panel.notice.set(
            ids.length > 1
              ? { key: 'admin.requests.refusedMany', params: { count: ids.length } }
              : maker
                ? { key: 'admin.invites.removedFrom', params: { name: maker } }
                : { key: one, params: { name: names[0] } },
          );
          this.finish();
          if (ids.length === 1) {
            this.focus(ids[0], '.outcome');
          }
        },
        error: (error: unknown) => {
          this.panel.failed(error);
          this.finish();
        },
      });
  }

  private row(id: string): Row {
    return this.rows()!.find((row) => row.invite.id === id)!;
  }

  private change(ids: string[], to: (row: Row) => Row): void {
    this.rows.update((rows) => rows!.map((row) => (ids.includes(row.invite.id) ? to(row) : row)));
  }

  /** After a change, however it went: how many requests wait is for the server to say. */
  private finish(): void {
    this.panel.busy.set(false);
    // A list asked for before the change may not know of it: an approved request would offer
    // approval again, and a second link stops the first.
    if (this.asked && !this.asked.closed) {
      this.load();
    }
    // The answer may have been that the login has ended.
    if (this.panel.view().kind === 'in') {
      this.panel.load();
    }
  }

  private focus(id: string, part: string): void {
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`[data-invite="${CSS.escape(id)}"] ${part}`)
          ?.focus(),
      { injector: this.injector },
    );
  }
}
