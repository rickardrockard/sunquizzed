import { HttpClient, httpResource } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';
import { REQUEST_TIMEOUT, Problem, toProblem } from '../api/problem';
import { GameTokens } from '../game/game-tokens';
import { JoinDraft } from '../play/join-draft';

/**
 * Who the server says this browser is. `lapsed` is a login that has ended, but not been left.
 * `google` is there when login with Google is on.
 */
export type Account = { google?: true } & (
  | { kind: 'guest' }
  | { kind: 'user'; username: string; nickname?: string; administrator?: true }
  | { kind: 'lapsed' }
);

/** `unknown` until the server has answered, `failed` when it did not say. */
export type AccountState = Account | { kind: 'unknown' } | { kind: 'failed'; error: unknown };

/** Login and logout, see "Accounts" in docs/contracts/accounts.md. */
@Service()
export class Accounts {
  private readonly http = inject(HttpClient);
  private readonly tokens = inject(GameTokens);
  private readonly draft = inject(JoinDraft);
  private readonly resource = httpResource<Account>(
    () => ({ url: '/api/account', timeout: REQUEST_TIMEOUT }),
    { parse: parseAccount },
  );

  readonly state = computed<AccountState>(() => {
    const error = this.resource.error();
    if (error) {
      return { kind: 'failed', error };
    }
    return this.resource.hasValue() ? this.resource.value() : { kind: 'unknown' };
  });

  /** Whether login with Google is on, by what the server last said of this browser. */
  readonly google = computed(() => {
    const state = this.state();
    return 'google' in state && !!state.google;
  });

  /** Whether the server has yet to answer the last question. */
  readonly loading = this.resource.isLoading;

  private readonly logout = signal<'none' | 'sending' | 'done' | Problem>('none');
  readonly loggingOut = computed(() => this.logout() === 'sending');
  /** A logout whose answer was lost is done when the server then says guest. */
  readonly loggedOut = computed(() => {
    const logout = this.logout();
    return (
      this.state().kind === 'guest' &&
      (logout === 'done' || (typeof logout === 'object' && !!logout.outcomeUnknown))
    );
  });
  readonly logoutProblem = computed(() => {
    const logout = this.logout();
    return typeof logout === 'object' && !this.loggedOut() ? logout : null;
  });

  /** What became of an earlier logout is old news to a page that is opened now. */
  forgetLogout(): void {
    if (!this.loggingOut()) {
      this.logout.set('none');
    }
  }

  /** Asks again: a login may have ended, or been made in another tab. */
  refresh(): void {
    if (!this.resource.isLoading()) {
      this.resource.reload();
    }
  }

  /** The server has no account for this browser any more. */
  becomeGuest(): void {
    this.resource.set(this.google() ? { kind: 'guest', google: true } : { kind: 'guest' });
  }

  /**
   * Once logged out, this browser is nobody in any game either. The games are forgotten before the
   * request is sent, as its answer may never come, or the page be left. It goes on also then.
   */
  logOut(): void {
    if (this.loggingOut()) {
      return;
    }
    this.logout.set('sending');
    this.draft.forgetInEveryTab();
    const before = this.state();
    const restore = this.tokens.forgetAll();
    this.http.post('/api/logout', null, { timeout: REQUEST_TIMEOUT }).subscribe({
      next: () => {
        this.becomeGuest();
        this.logout.set('done');
      },
      error: (error: unknown) => {
        const problem = toProblem(error);
        this.logout.set(problem);
        // The server says what became of it. Refused, and nothing has changed.
        if (problem.outcomeUnknown) {
          this.refresh();
        } else if (before.kind === 'user') {
          this.restoreFor(before.username, restore);
        }
      },
    });
  }

  /** Not if someone else has logged in here since, in another tab: they would get the games. */
  private restoreFor(username: string, restore: () => void): void {
    this.http.get<unknown>('/api/account', { timeout: REQUEST_TIMEOUT }).subscribe({
      next: (body) => {
        const account = parseAccount(body);
        if (account.kind === 'user' && account.username === username) {
          restore();
        }
      },
      // Who it is cannot be told: the games stay forgotten.
      error: () => this.refresh(),
    });
  }
}

/** A guest has no body, 204, unless Google is on. */
function parseAccount(body: unknown): Account {
  if (body === null) {
    return { kind: 'guest' };
  }
  const account = body as Partial<Record<string, unknown>> | undefined;
  const google = account?.['google'] === true ? { google: true as const } : {};
  if (account?.['lapsed'] === true) {
    return { kind: 'lapsed', ...google };
  }
  if (google.google && account?.['username'] === undefined) {
    return { kind: 'guest', ...google };
  }
  if (typeof account?.['username'] !== 'string') {
    throw new Error('Unexpected response from /api/account');
  }
  const nickname = typeof account['nickname'] === 'string' ? account['nickname'] : undefined;
  const administrator = account['administrator'] === true ? true : undefined;
  return { kind: 'user', username: account['username'], nickname, administrator, ...google };
}
