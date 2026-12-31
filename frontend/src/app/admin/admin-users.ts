import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { LoadError } from '../api/load-error';
import { When } from '../history/when';
import { formatBytes } from '../quizzes/media/media-api';
import { Icon } from '../ui/icon';
import { AdminApi, User } from './admin-api';
import { AdminPanel } from './admin-panel';
import { AdminUserDialog, Owned } from './admin-user-dialog';
import { Address } from './address';

/**
 * The users, those without an account first. A row that has been deleted keeps its place and says
 * so, so that nothing moves under a finger on its way to the next one. The list is only made anew
 * when it is asked for.
 */
@Component({
  selector: 'app-admin-users',
  imports: [Address, AdminUserDialog, Icon, LoadError, TranslatePipe, When],
  template: `
    @if (rows() === null) {
      @if (error(); as error) {
        <app-load-error role="alert" [error]="error" (retry)="load()" />
      } @else {
        <p class="soft">{{ 'admin.users.loading' | translate }}</p>
      }
    } @else {
      <section class="stack" aria-labelledby="users-heading">
        <h2 id="users-heading">{{ 'admin.users.title' | translate }}</h2>
        <ul class="stack tight">
          @for (row of rows(); track row.user.id) {
            <li class="card stack tight" [attr.data-user]="row.user.id">
              <h3 class="verbatim">{{ nameOf(row.user) }}</h3>
              @if (row.user.administrator) {
                <p class="tag small">
                  <app-icon name="check" />{{ 'admin.users.administrator' | translate }}
                </p>
              }
              @if (row.user.email; as email) {
                <p class="email"><app-address [address]="email" /></p>
              }
              @if (row.user.registeredAt; as time) {
                <p class="soft small">
                  {{ 'admin.users.registered' | translate: { time: (time | when) } }}
                </p>
              }
              @if (row.user.account) {
                <p class="soft small">
                  {{
                    'admin.users.owns'
                      | translate
                        : {
                            quizzes: row.user.quizzes,
                            files: row.user.files,
                            size: size(row.user.bytes),
                          }
                  }}
                </p>
              } @else {
                <p class="tag small">
                  <app-icon name="alert" />{{ 'admin.users.noAccount' | translate }}
                </p>
              }
              <div class="actions">
                <div class="row" [class.unseen]="row.deleted">
                  <button
                    type="button"
                    class="button"
                    [attr.aria-label]="
                      'admin.users.manageNamed' | translate: { name: nameOf(row.user) }
                    "
                    (click)="managing.set(row.user)"
                  >
                    {{ 'admin.users.manage' | translate }}
                  </button>
                </div>
                @if (row.deleted) {
                  <p class="outcome" tabindex="-1">
                    <app-icon name="cross" />{{ 'admin.users.deleted' | translate }}
                  </p>
                }
              </div>
            </li>
          } @empty {
            <li class="soft">{{ 'admin.users.none' | translate }}</li>
          }
        </ul>
      </section>
    }

    @if (managing(); as user) {
      <app-admin-user-dialog
        [user]="user"
        (owns)="owns(user.id, $event)"
        (marked)="marked(user.id, $event)"
        (deleted)="gone(user)"
        (closed)="managing.set(null)"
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
    h3,
    .email {
      overflow-wrap: anywhere;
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
  host: { '(window:online)': 'recover()' },
})
export class AdminUsers {
  private readonly api = inject(AdminApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly translate = inject(TranslateService);
  protected readonly panel = inject(AdminPanel);

  private asked: Subscription | null = null;
  protected readonly rows = signal<{ user: User; deleted?: boolean }[] | null>(null);
  protected readonly error = signal<unknown>(null);
  protected readonly managing = signal<User | null>(null);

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
      .users()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.error.set(null);
          this.rows.set(users.map((user) => ({ user })));
          this.panel.names.set(
            new Map(users.flatMap(({ id, username }) => (username ? [[id, username]] : []))),
          );
          this.panel.emails.set(
            new Set(users.flatMap(({ email }) => (email ? [email.toLowerCase()] : []))),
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

  protected nameOf(user: User): string {
    return user.username ?? this.translate.instant('admin.users.unknown', { id: user.id });
  }

  protected size(bytes: number): string {
    return formatBytes(bytes, this.translate.currentLang() ?? 'en');
  }

  /** The dialog has deleted something of its user's. */
  protected owns(id: string, owned: Owned): void {
    this.rows.update((rows) =>
      rows!.map((row) => (row.user.id === id ? { ...row, user: { ...row.user, ...owned } } : row)),
    );
    this.panel.load();
  }

  protected marked(id: string, administrator: boolean): void {
    this.rows.update((rows) =>
      rows!.map((row) =>
        row.user.id === id ? { ...row, user: { ...row.user, administrator } } : row,
      ),
    );
  }

  /** The dialog has deleted its user. */
  protected gone(user: User): void {
    this.rows.update((rows) =>
      rows!.map((row) => (row.user.id === user.id ? { ...row, deleted: true } : row)),
    );
    this.managing.set(null);
    this.panel.notice.set({ key: 'admin.users.deletedOne', params: { name: this.nameOf(user) } });
    this.panel.load();
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLElement>(`[data-user="${CSS.escape(user.id)}"] .outcome`)
          ?.focus(),
      { injector: this.injector },
    );
  }
}
