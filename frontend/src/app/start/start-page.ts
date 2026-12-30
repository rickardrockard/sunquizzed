import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { Accounts } from '../account/accounts';
import { LoginLink } from '../account/login-link';
import { NewcomerHint } from '../account/newcomer-hint';
import { injectRegistration } from '../account/registration';
import { useAccountTexts } from '../account/texts';
import { LoadError } from '../api/load-error';
import { toProblem } from '../api/problem';
import { isPin, typedPin } from '../game/game-state';
import { MyGame, MyGames } from '../game/my-games';
import { InfoApi } from '../info/info-api';
import { lastLogout } from '../play/join-draft';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { AppVersion } from '../ui/version';

@Component({
  selector: 'app-start-page',
  imports: [
    AppVersion,
    Dialog,
    LanguageChoice,
    Icon,
    LoadError,
    LoginLink,
    NewcomerHint,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './start-page.html',
  styleUrl: './start-page.css',
  host: {
    '(window:online)': 'recover()',
    // A game may have started or ended meanwhile, and so may a login.
    '(window:focus)': 'look()',
    '(document:visibilitychange)': 'look()',
  },
})
export class StartPage {
  /**
   * `failed`, `busy`, `uninvited` or `closed` when a login or registration did not end in one, as the
   * address says.
   */
  readonly login = input<string>();

  protected readonly info = inject(InfoApi).appInfo();
  protected readonly accounts = inject(Accounts);
  protected readonly error = computed(() => {
    const account = this.accounts.state();
    return (
      this.info.error() ?? (account.kind === 'failed' ? account.error : (this.gamesError() ?? null))
    );
  });
  private readonly myGames = inject(MyGames);
  /** Whether one without an account can get one. */
  protected readonly registration = injectRegistration();
  /** As the server last listed them, for whom, and before which logout. */
  private readonly games = signal<{
    owner: string;
    since: string | null;
    list: MyGame[];
  } | null>(null);
  private readonly gamesError = signal<unknown>(null);
  private asked: Subscription | null = null;
  /** The games that the user logged in here can go back to. */
  protected readonly running = computed(() => {
    const account = this.accounts.state();
    const games = this.games();
    return account.kind === 'user' && games?.owner === account.username ? games.list : [];
  });
  /** A game that the account both hosts and plays in is listed twice, but is one game. */
  protected readonly gameCount = computed(
    () => new Set(this.running().map((game) => game.pin)).size,
  );
  /** The list of what to go back to is open. */
  protected readonly choosing = signal(false);
  private readonly status = viewChild.required<ElementRef<HTMLElement>>('status');
  private readonly pinField = viewChild.required<ElementRef<HTMLInputElement>>('pinField');
  private readonly router = inject(Router);
  /** Whether the logout under way was asked for on this page. */
  private pressed = false;

  protected readonly pin = signal('');
  private readonly tried = signal(false);
  protected readonly pinError = computed(() =>
    this.tried() && !isPin(typedPin(this.pin())) ? 'join.pinDigits' : null,
  );

  constructor() {
    useAccountTexts();
    // Each time the server says who this is, their games are asked for again.
    effect(() => {
      const account = this.accounts.state();
      untracked(() => {
        if (this.mayBeNew(account.kind)) {
          this.registration.ask();
        }
        if (account.kind === 'user') {
          this.findGames(account.username);
        } else if (account.kind !== 'unknown' && account.kind !== 'failed') {
          this.asked?.unsubscribe();
          this.games.set(null);
          this.gamesError.set(null);
        }
      });
    });
    // Nothing is left to choose from: the login ended, or someone else is here.
    effect(() => {
      if (this.choosing() && !this.running().length) {
        this.choosing.set(false);
      }
    });
    inject(DestroyRef).onDestroy(() => this.asked?.unsubscribe());
    this.accounts.forgetLogout();
    this.accounts.refresh();
    // The button that was pressed is gone.
    effect(() => {
      if (this.accounts.loggedOut() && this.pressed) {
        this.pressed = false;
        this.status().nativeElement.focus({ preventScroll: true });
      }
    });
  }

  protected logOut(): void {
    this.pressed = true;
    this.accounts.logOut();
  }

  protected join(event: Event): void {
    event.preventDefault();
    const pin = typedPin(this.pin());
    if (isPin(pin)) {
      void this.router.navigate(['/play', pin]);
    } else {
      this.tried.set(true);
      this.pinField().nativeElement.focus();
    }
  }

  protected retry(): void {
    // The button disappears while loading; keep keyboard and screen reader users in place.
    this.status().nativeElement.focus();
    this.recover();
  }

  protected look(): void {
    if (document.visibilityState === 'visible') {
      this.accounts.refresh();
    }
  }

  /** Takes part in the game in this browser too. The link then leads to it. */
  protected takeUp(game: MyGame): void {
    const since = this.games()?.since ?? null;
    if (!this.myGames.keep(game, since)) {
      this.accounts.refresh();
    }
  }

  private findGames(owner: string): void {
    const since = lastLogout();
    this.asked?.unsubscribe();
    this.asked = this.myGames.list().subscribe({
      next: (list) => {
        this.gamesError.set(null);
        if (lastLogout() === since) {
          this.games.set({ owner, since, list });
        }
        if (list.length < 2) {
          this.choosing.set(false);
        }
      },
      // What was listed stays, unless the login has ended.
      error: (error: unknown) => {
        if (toProblem(error).code !== 'login_required') {
          this.gamesError.set(error);
          return;
        }
        this.gamesError.set(null);
        if (this.games()) {
          this.games.set(null);
          this.accounts.refresh();
        }
      },
    });
  }

  protected recover(): void {
    if (this.gamesError()) {
      this.accounts.refresh();
    }
    if (this.info.error()) {
      this.info.reload();
    }
    const account = this.accounts.state().kind;
    if (account === 'failed') {
      this.accounts.refresh();
    } else if (this.mayBeNew(account)) {
      this.registration.ask();
    }
  }

  /**
   * A guest, or one who has just logged in as a user without an account and may never have had an
   * invite.
   */
  private mayBeNew(account: string): boolean {
    return account === 'guest' || (account === 'lapsed' && this.login() === 'uninvited');
  }
}
