import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LoadError } from '../api/load-error';
import { GameTokens } from '../game/game-tokens';
import { RunningGames } from '../game/running-games';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { Shell } from '../ui/shell';
import { AccountDeletion, Deletion } from './account-deletion';
import { AccountGoogle } from './account-google';
import { AccountGuard } from './account-guard';
import { AccountInvites, InviteFailure } from './account-invites';
import { AccountState, Accounts } from './accounts';
import { LoginLink } from './login-link';
import { LoginPrompt } from './login-prompt';
import { useAccountTexts } from './texts';

/** `/account`: who is logged in, and deleting that account. */
@Component({
  selector: 'app-account-page',
  imports: [
    AccountGoogle,
    AccountGuard,
    AccountInvites,
    Icon,
    LanguageChoice,
    LoadError,
    LoginLink,
    LoginPrompt,
    RouterLink,
    Shell,
    TranslatePipe,
  ],
  templateUrl: './account-page.html',
  styles: `
    /* An address is one long word. */
    .address {
      overflow-wrap: anywhere;
    }
    .consequences li {
      list-style: disc;
      margin-inline-start: var(--space-5);
    }
  `,
  host: {
    '(window:online)': 'recover()',
    '(window:focus)': 'look()',
    '(document:visibilitychange)': 'look()',
  },
})
export class AccountPage {
  protected readonly accounts = inject(Accounts);
  protected readonly administrator = computed(() => {
    const account = this.accounts.state();
    return account.kind === 'user' && !!account.administrator;
  });
  protected readonly deletion = inject(AccountDeletion);

  /** How far the deletion of whoever is named here has come: another user's is not theirs. */
  private readonly outcome = computed<Deletion>(() => {
    // Read first: whom it concerns changes only with it.
    const state = this.deletion.state();
    const account = this.accounts.state();
    return account.kind === 'user' && account.username !== this.deletion.concerns()
      ? { kind: 'idle' }
      : state;
  });
  /** What the page says instead of the account, once its fate is out of this page's hands. */
  protected readonly over = computed(() => {
    const state = this.outcome();
    // Still named after an unknown outcome: the account is shown, with that said at the bottom.
    if (state.kind === 'unreachable') {
      return state.listed ? null : state.kind;
    }
    return state.kind === 'deleted' || state.kind === 'ended' || state.kind === 'checking'
      ? state.kind
      : null;
  });
  protected readonly unsure = computed(() => {
    const state = this.outcome();
    return state.kind === 'unreachable' && !!state.listed;
  });
  protected readonly failure = computed(() => {
    const state = this.outcome();
    return state.kind === 'failed' ? state : null;
  });
  protected readonly sending = computed(() => this.outcome().kind === 'sending');
  /** A request is under way, whoever's it is: another cannot be made. */
  protected readonly busy = computed(() => this.deletion.state().kind === 'sending');
  /** The last user that the server named: it may for a moment say nothing. */
  protected readonly username = linkedSignal<AccountState, string | null>({
    source: this.accounts.state,
    computation: (state, previous) => {
      if (state.kind === 'unknown' || state.kind === 'failed') {
        return previous?.value ?? null;
      }
      return state.kind === 'user' ? state.username : null;
    },
  });
  /** Closed for another user, and after an outcome that was not heard: it is asked for anew. */
  protected readonly confirming = linkedSignal({
    source: () => `${this.username()} ${this.over()} ${this.unsure()}`,
    computation: () => false,
  });

  /** Said in the bar at the bottom; another user's is not this one's. */
  protected readonly inviteFailure = linkedSignal<string | null, InviteFailure | null>({
    source: this.username,
    computation: () => null,
  });

  private readonly runningGames = inject(RunningGames);
  private readonly tokens = inject(GameTokens);
  /**
   * The confirmation has room for the warning from the moment it opens, so that a late answer
   * about a game moves nothing: it is there if this browser has ever been a host that it knows of.
   */
  protected readonly mayHost = computed(() => this.confirming() && this.tokens.hosted().length > 0);
  /** A game that this browser hosts is under way. */
  protected readonly hosting = signal(false);

  constructor() {
    useAccountTexts();
    // Asked each time the confirmation opens: a game may have started or ended since.
    effect((onCleanup) => {
      const confirming = this.confirming();
      untracked(() => {
        this.hosting.set(false);
        if (confirming) {
          onCleanup(this.runningGames.find(() => this.hosting.set(true)));
        }
      });
    });
    inject(DestroyRef).onDestroy(() => this.deletion.abandon());
    this.deletion.forget();
    this.accounts.refresh();
    // Logged in again after all: the account is there.
    effect(() => {
      if (this.accounts.state().kind === 'user' && !this.accounts.loading()) {
        untracked(() => {
          if (this.deletion.state().kind === 'ended') {
            this.deletion.forget();
          }
        });
      }
    });
  }

  /** Back in view. The guard does this around the account, but not around what replaces it. */
  protected look(): void {
    if (this.over() && document.visibilityState === 'visible') {
      this.accounts.refresh();
    }
  }

  protected toggle(): void {
    if (!this.busy()) {
      this.confirming.update((open) => !open);
    }
  }

  protected confirm(): void {
    const username = this.username();
    if (username !== null && !this.busy()) {
      this.deletion.delete(username);
    }
  }

  protected recover(): void {
    if (this.over() === 'unreachable') {
      this.deletion.check();
    } else if (this.accounts.state().kind === 'failed') {
      this.accounts.refresh();
    }
  }
}
