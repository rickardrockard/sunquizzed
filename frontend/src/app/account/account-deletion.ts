import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Service, inject, signal } from '@angular/core';
import { Observable, Subscription, catchError, map, of } from 'rxjs';
import { REQUEST_TIMEOUT, toProblem } from '../api/problem';
import { GameTokens } from '../game/game-tokens';
import { JoinDraft, lastLogout } from '../play/join-draft';
import { Accounts } from './accounts';

/** Longer than the server may take: it waits for Keycloak, and for other deletions before this. */
export const DELETE_TIMEOUT = 30_000;

/**
 * How far a deletion has come. `failed` says that the account is still there, or that nothing was
 * asked of the server: `key` is the text for why, and `login` whether a login is what is missing.
 * The last three are about a deletion whose outcome this browser did not hear; `listed` says that
 * the server still named the account then, which may be deleted a moment later.
 */
export type Deletion =
  | { kind: 'idle' | 'sending' | 'deleted' | 'checking' | 'ended' }
  | { kind: 'unreachable'; listed?: boolean }
  | { kind: 'failed'; key: string; reason?: string; login?: boolean };

/** Who the server says is here, asked without changing what the pages show. */
type Here = { user: string } | 'nobody' | { error: unknown };

/**
 * Deletes the account, see "Accounts" in docs/contracts/accounts.md. It goes on when the page is
 * left, and ends only when it is known what became of the account, or how to find out.
 */
@Service()
export class AccountDeletion {
  private readonly http = inject(HttpClient);
  private readonly accounts = inject(Accounts);
  private readonly tokens = inject(GameTokens);
  private readonly draft = inject(JoinDraft);

  private readonly current = signal<Deletion>({ kind: 'idle' });
  readonly state = this.current.asReadonly();

  private readonly document = inject(DOCUMENT);

  /** Whose deletion `state` is about: nobody else who is logged in is shown it. */
  private username = '';
  /** A request's answer never said what became of it: it may be under way, or done. */
  private unknown = false;
  /** The question of who is here, before the request to delete. */
  private asking: Subscription | null = null;

  concerns(): string {
    return this.username;
  }

  /** What an earlier attempt came to is old news to a page that is opened now. */
  forget(): void {
    const { kind } = this.current();
    if (kind !== 'sending' && kind !== 'checking' && kind !== 'unreachable') {
      this.current.set({ kind: 'idle' });
    }
  }

  /** `username` has confirmed: nothing is sent unless it is still them who are here. */
  delete(username: string): void {
    if (this.current().kind === 'sending') {
      return;
    }
    if (username !== this.username) {
      this.unknown = false;
      this.username = username;
    }
    this.current.set({ kind: 'sending' });
    // Read before asking: a login made from here on replaces it, and the server then refuses.
    const proof = /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(this.document.cookie)?.[1] ?? '';
    // Another window may have logged someone else in here: theirs is not to be deleted.
    this.asking = this.here().subscribe((here) => {
      this.asking = null;
      const shown = this.accounts.state();
      if (here === 'nobody') {
        this.noLogin();
      } else if ('error' in here) {
        const { key } = toProblem(here.error);
        this.current.set({ kind: 'failed', key });
      } else if (here.user !== username || (shown.kind === 'user' && shown.username !== username)) {
        this.current.set({ kind: 'idle' });
        this.accounts.refresh();
      } else {
        this.send(proof);
      }
    });
  }

  /** The page with the confirmation is left: what has not been sent yet never is. */
  abandon(): void {
    if (this.asking) {
      this.asking.unsubscribe();
      this.asking = null;
      this.current.set({ kind: 'idle' });
    }
  }

  /**
   * Asks again what became of the account. That it is still there proves nothing: the server may
   * not be done deleting it, and says nothing of that.
   */
  check(): void {
    if (this.current().kind === 'checking') {
      return;
    }
    this.current.set({ kind: 'checking' });
    const username = this.username;
    this.here().subscribe((here) => {
      // Someone else has confirmed a deletion since.
      if (username !== this.username) {
        return;
      }
      if (here !== 'nobody' && 'error' in here) {
        this.current.set({ kind: 'unreachable' });
      } else if (here !== 'nobody' && here.user === this.username) {
        this.current.set({ kind: 'unreachable', listed: true });
      } else {
        this.ended();
      }
    });
  }

  private send(proof: string): void {
    this.draft.forgetInEveryTab();
    const restore = this.tokens.forgetAll();
    const since = lastLogout();
    const headers = { 'X-XSRF-TOKEN': proof };
    this.http.delete('/api/account', { headers, timeout: DELETE_TIMEOUT }).subscribe({
      next: () => {
        this.accounts.becomeGuest();
        // Someone else may have logged in here while it was under way.
        this.accounts.refresh();
        this.current.set({ kind: 'deleted' });
      },
      error: (error: unknown) => {
        const problem = toProblem(error);
        if (problem.outcomeUnknown) {
          this.unknown = true;
          this.check();
          return;
        }
        // An earlier request may still be under way: no refusal of this one says that the account
        // is there.
        if (this.unknown) {
          if (problem.code === 'login_required') {
            this.ended();
          } else {
            this.check();
          }
          return;
        }
        // Not over a logout made since.
        if (lastLogout() === since) {
          restore();
        }
        if (problem.code === 'login_required') {
          this.noLogin();
          return;
        }
        if (problem.code === 'csrf_failed') {
          // Someone has logged in here meanwhile.
          this.accounts.refresh();
        }
        this.current.set({ kind: 'failed', key: 'myAccount.refused', reason: problem.key });
      },
    });
  }

  private noLogin(): void {
    if (this.unknown) {
      this.ended();
    } else {
      this.current.set({ kind: 'failed', key: 'myAccount.loginEnded', login: true });
    }
  }

  private ended(): void {
    this.accounts.refresh();
    this.current.set({ kind: 'ended' });
  }

  private here(): Observable<Here> {
    return this.http.get<unknown>('/api/account', { timeout: REQUEST_TIMEOUT }).pipe(
      map((body): Here => {
        const username = (body as { username?: unknown } | null)?.username;
        return typeof username === 'string' ? { user: username } : 'nobody';
      }),
      catchError((error: unknown) => of<Here>({ error })),
    );
  }
}
