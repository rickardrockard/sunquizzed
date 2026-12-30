import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LanguageChoice } from '../ui/language-choice';
import { AccountState, Accounts } from './accounts';
import { LoginLink } from './login-link';

/**
 * Around a page that shows what one user owns. When the tab comes back into view and that user is no
 * longer the one logged in, the page is hidden, not removed: what was typed is there when the owner
 * is back.
 */
@Component({
  selector: 'app-account-guard',
  imports: [LanguageChoice, LoginLink, TranslatePipe],
  template: `
    @if (away(); as account) {
      <main class="hero">
        <app-language-choice />
        <div class="card stack">
          @if (account.kind === 'user') {
            <h1>{{ 'away.otherUser' | translate }}</h1>
            <p>{{ 'away.otherText' | translate: { name: owner() } }}</p>
          } @else {
            <h1>
              {{ (account.kind === 'lapsed' ? 'account.lapsed' : 'account.loggedOut') | translate }}
            </h1>
          }
          @if (unsaved()) {
            <p class="strong">{{ 'away.kept' | translate }}</p>
          }
          @if (account.kind === 'user') {
            <a class="button wide" href="/" target="_blank">{{ 'away.startPage' | translate }}</a>
            <a class="button quiet" href="/quizzes">{{ 'away.mine' | translate }}</a>
          } @else {
            <a class="button primary wide big" appLogin [newTab]="true">
              {{ 'account.logInNewTab' | translate }}
            </a>
          }
        </div>
      </main>
    }
    <div class="guarded" [hidden]="away()">
      <ng-content />
    </div>
  `,
  styles: `
    :host,
    .guarded {
      display: contents;
    }
    .guarded[hidden] {
      display: none;
    }
  `,
  host: {
    '(window:focus)': 'look()',
    '(document:visibilitychange)': 'look()',
  },
})
export class AccountGuard {
  /** Something on the page would be lost by leaving it. */
  readonly unsaved = input(false);
  /** The owner is logged in again, and the page is shown. */
  readonly back = output();
  /**
   * Who the owner is was learned only after the page was opened: what it shows may be somebody
   * else's, and is to be fetched again.
   */
  readonly unsure = output();

  private readonly accounts = inject(Accounts);
  /** Who was logged in when the page was opened. */
  protected readonly owner = signal<string | null>(null);
  /** The last thing the server said: no answer is no change. */
  private readonly account = linkedSignal<AccountState, AccountState | null>({
    source: this.accounts.state,
    computation: (state, previous) =>
      state.kind === 'unknown' || state.kind === 'failed' ? (previous?.value ?? null) : state,
  });
  /** The page is hidden. */
  readonly away = computed(() => {
    const owner = this.owner();
    const account = this.account();
    if (owner === null || account === null) {
      return null;
    }
    return account.kind === 'user' && account.username === owner ? null : account;
  });

  constructor() {
    this.accounts.refresh();
    let missed = false;
    effect(() => {
      const state = this.accounts.state();
      // Not what was known before this page asked.
      if (this.accounts.loading() || state.kind === 'unknown') {
        return;
      }
      untracked(() => {
        if (this.owner() !== null) {
          return;
        }
        if (state.kind !== 'user') {
          missed = true;
          return;
        }
        this.owner.set(state.username);
        if (missed) {
          this.unsure.emit();
        }
      });
    });
    let hidden = false;
    effect(() => {
      const away = this.away() !== null;
      if (hidden && !away) {
        untracked(() => this.back.emit());
      }
      hidden = away;
    });
  }

  protected look(): void {
    if (document.visibilityState === 'visible') {
      this.accounts.refresh();
    }
  }
}
