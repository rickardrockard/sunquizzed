import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Accounts } from '../account/accounts';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { LoadError } from '../api/load-error';
import { When } from '../history/when';
import { SETTLE } from '../game/settle';
import { formatBytes } from '../quizzes/media/media-api';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { AdminApi, AdminProblem, OwnedQuiz, User, UserDetail, adminProblem } from './admin-api';
import { AdminPanel } from './admin-panel';
import { AdminQuiz } from './admin-quiz';
import { AdminUserFiles } from './admin-user-files';
import { AdminUserInvites } from './admin-user-invites';
import { Confirm } from './confirm';
import { Address } from './address';
import { Help } from '../help/help';

/** What is shown of one user: the facts, a question about them, a new password, or a quiz. */
type Step = 'facts' | 'reset' | 'password' | 'delete' | 'quiz';

/** What the list of users says that one of them has. */
export type Owned = Pick<User, 'quizzes' | 'files' | 'bytes'>;

/**
 * One user: what is theirs, to read and delete, resetting the password, unlocking and deleting the
 * user. It stays open while a change is under way, so that no answer is lost.
 */
@Component({
  selector: 'app-admin-user-dialog',
  imports: [
    Help,
    Address,
    AdminQuiz,
    AdminUserFiles,
    AdminUserInvites,
    Confirm,
    Dialog,
    Icon,
    LoadError,
    TranslatePipe,
    When,
  ],
  template: `
    <app-dialog
      #dialog
      labelledBy="admin-user"
      [top]="true"
      [keepOpen]="pending() || arriving()"
      (closed)="closed.emit()"
    >
      <!-- At the top, where nothing that arrives can move it. -->
      <div class="head">
        <h2 id="admin-user" class="verbatim">
          {{ user().username ?? ('admin.users.unknown' | translate: { id: user().id }) }}
        </h2>
        <button
          type="button"
          class="button close"
          data-first-focus
          [attr.aria-disabled]="pending()"
          (click)="settled($event) && dialog.close()"
        >
          {{ 'admin.user.close' | translate }}
        </button>
      </div>

      @if (error(); as error) {
        <app-load-error role="alert" [error]="error" (retry)="load()" />
      } @else if (user().username && !detail()) {
        <p class="soft">{{ 'admin.user.loading' | translate }}</p>
      } @else {
        @switch (step()) {
          @case ('facts') {
            @if (detail(); as detail) {
              @if (detail.email; as email) {
                <p class="email"><app-address [address]="email" /></p>
              }
              @if (detail.registeredAt; as time) {
                <p class="soft">
                  {{ 'admin.users.registered' | translate: { time: (time | when) } }}
                </p>
              }
              @if (!detail.account) {
                <div class="stack tight">
                  <p class="tag">
                    <app-icon name="alert" />{{ 'admin.users.noAccount' | translate }}
                  </p>
                  <p>{{ 'admin.user.noAccountText' | translate }}</p>
                </div>
              }
              @if (detail.administrator) {
                <p class="tag">
                  <app-icon name="check" />{{ 'admin.users.administrator' | translate }}
                </p>
              }
              <p class="tag">
                <app-icon [name]="detail.locked ? 'alert' : 'check'" />
                {{ (detail.locked ? 'admin.user.locked' : 'admin.user.notLocked') | translate }}
              </p>
              <!-- Only one with an account can have invites. -->
              @if (detail.account) {
                <app-admin-user-invites
                  [left]="detail.invitesLeft ?? 0"
                  [busy]="pending()"
                  (save)="setInvites($event)"
                />
              }
            } @else {
              <p>{{ 'admin.user.gone' | translate }}</p>
            }
            <div class="row">
              @if (detail(); as detail) {
                <button
                  type="button"
                  class="button reset"
                  [attr.aria-disabled]="pending()"
                  (click)="ask('reset')"
                >
                  {{ 'admin.user.reset' | translate }}
                </button>
                <button
                  type="button"
                  class="button"
                  [attr.aria-disabled]="!detail.locked || pending()"
                  (click)="unlock()"
                >
                  {{ 'admin.user.unlock' | translate }}
                </button>
                @if (detail.account) {
                  <button
                    type="button"
                    class="button mark"
                    [attr.aria-disabled]="pending()"
                    (click)="mark(!detail.administrator)"
                  >
                    {{
                      (detail.administrator
                        ? 'admin.user.removeAdministrator'
                        : 'admin.user.makeAdministrator'
                      ) | translate
                    }}
                  </button>
                  @if (!detail.administrator) {
                    <app-help topic="administrator" />
                  }
                }
              }
              <button
                type="button"
                class="button delete"
                [attr.aria-disabled]="pending()"
                (click)="ask('delete')"
              >
                <app-icon name="trash" />{{ 'admin.user.delete' | translate }}
              </button>
            </div>
          }
          @case ('reset') {
            <div class="stack" role="group" aria-labelledby="reset-question">
              <p class="strong" id="reset-question">{{ 'admin.reset.question' | translate }}</p>
              <p>{{ 'admin.reset.text' | translate }}</p>
              @if (accounts.google()) {
                <p>{{ 'admin.reset.google' | translate }}</p>
              }
              <app-confirm
                yes="admin.reset.yes"
                [busy]="pending()"
                (cancelled)="back('reset')"
                (confirmed)="reset()"
              />
            </div>
          }
          @case ('password') {
            <p id="new-password">{{ 'admin.password.title' | translate }}</p>
            <p class="password" tabindex="-1" aria-describedby="new-password">{{ password() }}</p>
            <div class="banner">
              <app-icon name="alert" />
              <p>{{ 'admin.password.warning' | translate }}</p>
            </div>
            <div class="row">
              @if (canCopy) {
                <button type="button" class="button" (click)="copy()">
                  {{ 'admin.password.copy' | translate }}
                </button>
              }
              <button
                type="button"
                class="button primary"
                (click)="settled($event) && back('reset')"
              >
                {{ 'admin.password.done' | translate }}
              </button>
            </div>
          }
          @case ('delete') {
            <div class="stack" role="group" aria-labelledby="delete-question">
              <p class="strong" id="delete-question">{{ 'admin.delete.question' | translate }}</p>
              <ul class="stack tight consequences">
                <li>
                  {{ 'admin.delete.quizzes' | translate: { count: quizCount() } }}
                  @if (detail()) {
                    <ul>
                      @for (quiz of quizzes(); track quiz.id) {
                        <li class="verbatim">{{ quiz.title }}</li>
                      }
                    </ul>
                  }
                </li>
                <li>
                  {{
                    'admin.delete.files'
                      | translate: { count: fileCount(), size: size(byteCount()) }
                  }}
                  @if (detail()) {
                    <ul>
                      @for (file of files(); track file.file) {
                        <li class="verbatim">{{ file.name }}</li>
                      }
                    </ul>
                  }
                </li>
                <li>{{ 'admin.delete.played' | translate }}</li>
                <li>{{ 'admin.delete.hosted' | translate }}</li>
              </ul>
              <p class="strong">{{ 'admin.delete.final' | translate }}</p>
              <app-confirm
                yes="admin.delete.yes"
                [busy]="pending()"
                (cancelled)="back('delete')"
                (confirmed)="remove()"
              />
            </div>
          }
          @case ('quiz') {
            @if (reading(); as quiz) {
              <app-admin-quiz
                [quizId]="quiz.id"
                [title]="quiz.title"
                [(busy)]="pending"
                (back)="leaveQuiz(quiz.id)"
                (deleted)="quizDeleted(quiz.id)"
              />
            }
          }
        }

        <!-- Under the buttons: what appears must not move the one just pressed. -->
        @if (step() !== 'quiz') {
          <p class="soft" role="status">
            @if (pending() && step() !== 'facts') {
              {{ 'admin.user.saving' | translate }}
            } @else if (notice(); as notice) {
              {{ notice | translate }}
            }
          </p>
          @if (problem(); as problem) {
            <div class="banner error" role="alert">
              <app-icon name="alert" />
              <div class="stack tight">
                <p>{{ problem.key | translate }}</p>
                @if (problem.outcomeUnknown) {
                  <p>{{ 'admin.errors.unknownOutcome' | translate }}</p>
                }
              </div>
            </div>
          }
        }

        @if (step() === 'facts' && detail()) {
          <section class="stack tight">
            <h3>{{ 'admin.user.quizzes' | translate }}</h3>
            <ul class="stack tight">
              @for (quiz of detail()!.quizzes; track quiz.id) {
                <li class="quiz stack tight" [attr.data-quiz]="quiz.id">
                  <div>
                    <p class="verbatim strong">{{ quiz.title }}</p>
                    <p class="soft small">
                      {{ 'admin.user.questions' | translate: { count: quiz.questions } }} ·
                      {{ 'admin.user.changed' | translate: { time: (quiz.updatedAt | when) } }}
                    </p>
                  </div>
                  <div class="actions">
                    <div class="row" [class.unseen]="deletedQuizzes().has(quiz.id)">
                      <button
                        type="button"
                        class="button open"
                        [attr.aria-label]="'admin.quiz.openNamed' | translate: { name: quiz.title }"
                        [attr.aria-disabled]="pending()"
                        (click)="openQuiz(quiz)"
                      >
                        {{ 'admin.quiz.open' | translate }}
                      </button>
                    </div>
                    @if (deletedQuizzes().has(quiz.id)) {
                      <p class="outcome" tabindex="-1">
                        <app-icon name="cross" />{{ 'admin.users.deleted' | translate }}
                      </p>
                    }
                  </div>
                </li>
              } @empty {
                <li class="soft">{{ 'admin.user.noQuizzes' | translate }}</li>
              }
            </ul>
          </section>
          <section class="stack tight">
            <h3>{{ 'admin.user.files' | translate }}</h3>
            <app-admin-user-files
              [files]="detail()!.files"
              [deleted]="deletedFiles()"
              [(busy)]="pending"
              (removed)="fileDeleted($event)"
              (outdated)="refetch()"
            />
          </section>
        }
      }
    </app-dialog>
  `,
  styles: `
    .head {
      display: flex;
      gap: var(--space-3);
      align-items: flex-start;
      justify-content: space-between;
    }
    /* A long name takes the lines it needs; the button keeps its word whole. */
    .head button {
      flex: none;
    }
    h2 {
      min-width: 0;
      align-self: center;
    }
    h3 {
      font-size: var(--text-body);
    }
    .email {
      overflow-wrap: anywhere;
    }
    .tag {
      display: flex;
      gap: var(--space-2);
      align-items: center;
      font-weight: var(--font-weight-strong);
    }
    /* Read out to someone, or typed by hand: large, apart and whole. */
    .password {
      padding: var(--space-4);
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-medium);
      font-family: var(--font-body);
      font-size: var(--text-large);
      letter-spacing: 0.08em;
      text-align: center;
      user-select: all;
    }
    .quiz {
      padding: var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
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
    .consequences > li,
    .consequences li li {
      list-style: disc;
      margin-inline-start: var(--space-5);
    }
    [role='status']:empty {
      position: absolute;
    }
  `,
})
export class AdminUserDialog implements OnInit {
  readonly user = input.required<User>();
  readonly deleted = output();
  readonly closed = output();
  /** What the user has left after something of theirs was deleted. */
  readonly owns = output<Owned>();
  /** The user has become an administrator, or stopped being one. */
  readonly marked = output<boolean>();

  protected readonly accounts = inject(Accounts);
  private readonly api = inject(AdminApi);
  private readonly panel = inject(AdminPanel);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly language = inject(TranslateService).currentLang;

  protected readonly detail = signal<UserDetail | null>(null);
  protected readonly error = signal<unknown>(null);
  protected readonly step = signal<Step>('facts');
  protected readonly pending = signal(false);
  /** Translation key. */
  protected readonly notice = signal<string | null>(null);
  protected readonly problem = signal<AdminProblem | null>(null);
  protected readonly password = signal('');
  private passwordShown = -Infinity;
  /** A password that has just arrived: Escape was not meant for it. */
  protected readonly arriving = signal(false);
  /** The quiz that is being read. */
  protected readonly reading = signal<OwnedQuiz | null>(null);
  /** What has been deleted here keeps its place in the lists. */
  protected readonly deletedQuizzes = signal<ReadonlySet<string>>(new Set());
  protected readonly deletedFiles = signal<ReadonlySet<string>>(new Set());
  protected readonly quizzes = computed(
    () => this.detail()?.quizzes.filter(({ id }) => !this.deletedQuizzes().has(id)) ?? [],
  );
  protected readonly files = computed(
    () => this.detail()?.files.filter(({ file }) => !this.deletedFiles().has(file)) ?? [],
  );
  /** Only on https and on this computer does a browser let a page copy. */
  protected readonly canCopy = !!navigator.clipboard;

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    // Nothing is known of one whom the login service no longer has: only deleting works.
    if (!this.user().username) {
      return;
    }
    this.error.set(null);
    this.api
      .user(this.user().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => this.detail.set(detail),
        error: (error: unknown) => {
          if (adminProblem(error).code === 'user_not_found') {
            this.deleted.emit();
          } else if (!this.panel.left(error)) {
            this.error.set(error);
          }
        },
      });
  }

  protected quizCount(): number {
    return this.detail() ? this.quizzes().length : this.user().quizzes;
  }

  protected fileCount(): number {
    return this.detail() ? this.files().length : this.user().files;
  }

  protected byteCount(): number {
    return this.detail()
      ? this.files().reduce((sum, { bytes }) => sum + bytes, 0)
      : this.user().bytes;
  }

  /** The second of two quick taps must not throw away a password that has just arrived. */
  protected settled(event: MouseEvent): boolean {
    const early = event.detail > 0 && performance.now() - this.passwordShown < SETTLE;
    return !this.pending() && !early;
  }

  protected openQuiz(quiz: OwnedQuiz): void {
    if (this.pending()) {
      return;
    }
    this.notice.set(null);
    this.problem.set(null);
    this.reading.set(quiz);
    this.step.set('quiz');
  }

  protected leaveQuiz(id: string): void {
    if (this.pending()) {
      return;
    }
    this.step.set('facts');
    this.focus(`[data-quiz="${CSS.escape(id)}"] .open`);
  }

  protected quizDeleted(id: string): void {
    // The server removes what only this quiz used within a minute, and lists it until then.
    const only = this.files()
      .filter(({ quizzes }) => quizzes.length && quizzes.every((quiz) => quiz.id === id))
      .map(({ file }) => file);
    this.deletedQuizzes.update((ids) => new Set([...ids, id]));
    this.step.set('facts');
    this.focus(`[data-quiz="${CSS.escape(id)}"] .outcome`);
    this.report();
    this.refetch(only);
  }

  protected fileDeleted(file: string): void {
    this.deletedFiles.update((files) => new Set([...files, file]));
    this.report();
  }

  /**
   * Fetches anew, keeping the place of what is gone. Of `doomed`, those that nothing uses any more
   * are gone too, whether or not they are still listed.
   */
  protected refetch(doomed: string[] = []): void {
    this.api
      .user(this.user().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (now) => {
          const before = this.detail()!;
          const files = new Map(
            now.files
              .filter(({ file, inUse }) => inUse || !doomed.includes(file))
              .map((file) => [file.file, file]),
          );
          const gone = before.files.filter(({ file }) => !files.has(file));
          this.deletedFiles.update((old) => new Set([...old, ...gone.map(({ file }) => file)]));
          this.detail.set({
            ...now,
            quizzes: before.quizzes,
            files: before.files.map((file) => files.get(file.file) ?? file),
          });
          this.report();
        },
        error: (error: unknown) => {
          if (adminProblem(error).code === 'user_not_found') {
            this.deleted.emit();
          } else {
            this.panel.left(error);
          }
        },
      });
  }

  private report(): void {
    this.owns.emit({
      quizzes: this.quizCount(),
      files: this.fileCount(),
      bytes: this.byteCount(),
    });
  }

  protected size(bytes: number): string {
    return formatBytes(bytes, this.language() ?? 'en');
  }

  protected ask(step: 'reset' | 'delete'): void {
    // What is under way would be dropped with the list that it belongs to, and never be done with.
    if (this.pending()) {
      return;
    }
    this.notice.set(null);
    this.problem.set(null);
    this.step.set(step);
    this.focus('.cancel');
  }

  /** Back to the facts, and to the button that led away from them. */
  protected back(from: 'reset' | 'delete'): void {
    this.password.set('');
    this.problem.set(null);
    this.step.set('facts');
    this.focus(`.button.${from}`);
  }

  protected reset(): void {
    this.change(this.api.resetPassword(this.user().id), (password) => {
      this.password.set(password);
      // A reset takes the mark too.
      this.detail.update((detail) => detail && { ...detail, locked: false, administrator: false });
      this.marked.emit(false);
      this.passwordShown = performance.now();
      this.arriving.set(true);
      setTimeout(() => this.arriving.set(false), SETTLE);
      this.step.set('password');
      this.focus('.password');
    });
  }

  protected unlock(): void {
    if (!this.detail()?.locked) {
      return;
    }
    this.change(this.api.unlock(this.user().id), () => {
      this.detail.update((detail) => detail && { ...detail, locked: false });
      this.notice.set('admin.user.unlocked');
    });
  }

  protected setInvites(left: number): void {
    this.change(this.api.setInvites(this.user().id, left), () => {
      this.detail.update((detail) => detail && { ...detail, invitesLeft: left });
      this.notice.set('admin.userInvites.saved');
    });
  }

  protected mark(administrator: boolean): void {
    this.change(this.api.setAdministrator(this.user().id, administrator), () => {
      this.detail.update((detail) => detail && { ...detail, administrator });
      this.marked.emit(administrator);
    });
  }

  protected remove(): void {
    this.change(this.api.delete(this.user().id), () => this.deleted.emit());
  }

  protected copy(): void {
    navigator.clipboard.writeText(this.password()).then(
      () => this.notice.set('admin.password.copied'),
      () => this.notice.set('admin.password.notCopied'),
    );
  }

  private change<T>(request: Observable<T>, done: (answer: T) => void): void {
    if (this.pending()) {
      return;
    }
    this.pending.set(true);
    this.notice.set(null);
    this.problem.set(null);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (answer) => {
        this.pending.set(false);
        done(answer);
      },
      error: (error: unknown) => {
        this.pending.set(false);
        // Deleted already, perhaps by a try whose answer was lost.
        if (adminProblem(error).code === 'user_not_found') {
          this.deleted.emit();
        } else if (!this.panel.left(error)) {
          this.problem.set(adminProblem(error));
        }
      },
    });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
