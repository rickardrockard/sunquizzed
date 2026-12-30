import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { AdminApi, AdminProblem, Overview, adminProblem } from './admin-api';

/** What the page as a whole shows. */
export type View =
  | { kind: 'loading' }
  /** No administrator is set up, so there is nothing here. */
  | { kind: 'none' }
  | { kind: 'failed'; error: unknown }
  /** `ended` when a session that was there is gone. */
  | { kind: 'login'; ended: boolean }
  | { kind: 'in'; overview: Overview };

export interface Notice {
  key: string;
  params?: Record<string, unknown>;
}

/**
 * The state of `/admin` that its parts share: whether the administrator is logged in, as the server
 * says, and what is being told about. The page provides it.
 */
@Injectable()
export class AdminPanel {
  private readonly api = inject(AdminApi);
  private readonly destroyRef = inject(DestroyRef);
  private asked: Subscription | null = null;

  readonly view = signal<View>({ kind: 'loading' });
  /** The overview could not be fetched anew, and what is shown may be old. */
  readonly stale = signal<AdminProblem | null>(null);
  /** A change is under way: one at a time. */
  readonly busy = signal(false);
  readonly notice = signal<Notice | null>(null);
  /** The last change that did not work out. */
  readonly problem = signal<Notice[] | null>(null);
  /** The users' names by id, as the list of users last had them. */
  readonly names = signal<ReadonlyMap<string, string>>(new Map());
  /** The users' email addresses in lower case, as the list of users last had them. */
  readonly emails = signal<ReadonlySet<string>>(new Set());
  /** Counts the times a list has been asked for anew. */
  readonly refreshed = signal(0);

  /** Asks who is here, and how things are. What is shown stays until the answer. */
  load(): void {
    this.asked?.unsubscribe();
    if (this.view().kind === 'failed') {
      this.view.set({ kind: 'loading' });
    }
    this.asked = this.api
      .overview()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (overview) => {
          this.stale.set(null);
          this.view.set({ kind: 'in', overview });
        },
        error: (error: unknown) => {
          if (this.left(error)) {
            return;
          }
          if (this.view().kind === 'in') {
            this.stale.set(adminProblem(error));
          } else {
            this.view.set({ kind: 'failed', error });
          }
        },
      });
  }

  /** Whether the refusal says that this is no place for this browser, and shows what is. */
  left(error: unknown): boolean {
    const { code } = adminProblem(error);
    if (code === 'admin_login_required') {
      const view = this.view();
      this.forget();
      this.view.set({
        kind: 'login',
        ended: view.kind === 'in' || (view.kind === 'login' && view.ended),
      });
      return true;
    }
    if (code === 'not_found') {
      this.forget();
      this.view.set({ kind: 'none' });
      return true;
    }
    return false;
  }

  loggedOut(): void {
    this.asked?.unsubscribe();
    this.forget();
    this.view.set({ kind: 'login', ended: false });
  }

  /** Says why a change did not work out, unless the page itself has to change. */
  failed(error: unknown, first?: Notice): void {
    if (this.left(error)) {
      return;
    }
    const { key, outcomeUnknown } = adminProblem(error);
    this.problem.set([
      ...(first ? [first] : []),
      { key },
      ...(outcomeUnknown ? [{ key: 'admin.errors.unknownOutcome' }] : []),
    ]);
  }

  /** Before a change: what was said of an earlier one is old. */
  begin(): void {
    this.busy.set(true);
    this.notice.set(null);
    this.problem.set(null);
  }

  private forget(): void {
    this.stale.set(null);
    this.busy.set(false);
    this.notice.set(null);
    this.problem.set(null);
    this.names.set(new Map());
    this.emails.set(new Set());
  }
}
