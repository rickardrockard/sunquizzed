import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, of, switchMap } from 'rxjs';
import { AccountGuard } from '../account/account-guard';
import { Accounts } from '../account/accounts';
import { LoginLink } from '../account/login-link';
import { LoginPrompt } from '../account/login-prompt';
import { useAccountTexts } from '../account/texts';
import { LoadError } from '../api/load-error';
import { Problem, toProblem } from '../api/problem';
import { Points } from '../game/format';
import { SETTLE } from '../game/settle';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { HistoryApi, Kind, ListedGame } from './history-api';
import { ListPosition, ListPositions } from './list-position';
import { When } from './when';
import { whoIsHere } from './who-is-here';

/** `/history` and `/history/hosted`: the games that the user has played, or hosted. */
@Component({
  selector: 'app-history-page',
  imports: [
    AccountGuard,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    Points,
    RouterLink,
    Shell,
    TranslatePipe,
    When,
  ],
  templateUrl: './history-page.html',
  styleUrl: './history.css',
  host: { '(window:online)': 'recover()' },
})
export class HistoryPage implements OnInit {
  /** From the route. */
  readonly kind = input.required<Kind>();

  private readonly api = inject(HistoryApi);
  private readonly positions = inject(ListPositions);
  private readonly accounts = inject(Accounts);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Null until the first page has come. */
  protected readonly games = signal<ListedGame[] | null>(null);
  protected readonly next = signal<string | undefined>(undefined);
  protected readonly loading = signal(false);
  /** Why the first page did not come. */
  protected readonly error = signal<unknown>(null);
  protected readonly needsLogin = signal(false);
  /** Why the following page did not come. */
  protected readonly problem = signal<Problem | null>(null);
  /**
   * The first of the games that have just been added where the button was: they take no press yet.
   */
  protected readonly fresh = signal<number | null>(null);
  private request: Subscription | null = null;
  private settling: ReturnType<typeof setTimeout> | undefined;
  /** Whom the server named before it was asked for what is shown. */
  private owner: string | null = null;
  /** Whether this page was opened from a game of this list. */
  private readonly returning: boolean;

  constructor() {
    useAccountTexts();
    const from = this.router.currentNavigation()?.previousNavigation?.finalUrl?.toString();
    this.returning = !!from && /^\/history\/(played|hosted)\/./.test(from);
    this.destroyRef.onDestroy(() => clearTimeout(this.settling));
  }

  ngOnInit(): void {
    const kept = this.positions.take(this.kind());
    this.load(this.returning ? kept : null);
  }

  /**
   * From the start: whose list it is may have changed, or what it holds. The server says who is here
   * before anything is shown, and a `kept` list is shown to its owner only.
   */
  protected load(kept: ListPosition | null = null): void {
    this.request?.unsubscribe();
    this.owner = null;
    this.games.set(null);
    this.next.set(undefined);
    this.error.set(null);
    this.problem.set(null);
    this.needsLogin.set(false);
    this.loading.set(true);
    this.request = whoIsHere(this.accounts, this.injector)
      .pipe(
        switchMap((account) => {
          this.owner = account.kind === 'user' ? account.username : null;
          return kept && kept.owner === this.owner ? of(kept) : this.api.list(this.kind());
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (list) => {
          this.loading.set(false);
          this.games.set(list.games);
          this.next.set(list.next);
          if (list === kept) {
            this.focusGame(kept.opened);
          }
        },
        error: (error: unknown) => {
          this.loading.set(false);
          if (toProblem(error).code === 'login_required') {
            this.needsLogin.set(true);
          } else {
            this.error.set(error);
          }
        },
      });
  }

  protected more(): void {
    const before = this.next();
    if (this.loading() || !before) {
      return;
    }
    this.problem.set(null);
    this.loading.set(true);
    this.request = this.api
      .list(this.kind(), before)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ games, next }) => {
          this.loading.set(false);
          const shown = this.games() ?? [];
          const known = new Set(shown.map((game) => game.gameId));
          this.fresh.set(shown.length);
          clearTimeout(this.settling);
          this.settling = setTimeout(() => this.fresh.set(null), SETTLE);
          this.games.set([...shown, ...games.filter((game) => !known.has(game.gameId))]);
          this.next.set(next);
        },
        error: (error: unknown) => {
          this.loading.set(false);
          const problem = toProblem(error);
          this.problem.set(problem);
          if (problem.code === 'login_required') {
            // The guard then hides the list.
            this.accounts.refresh();
          }
        },
      });
  }

  protected open(gameId: string): void {
    if (this.owner !== null) {
      this.positions.keep({
        kind: this.kind(),
        owner: this.owner,
        opened: gameId,
        games: this.games()!,
        next: this.next(),
      });
    }
  }

  protected recover(): void {
    if (this.error()) {
      this.load();
    }
  }

  private focusGame(gameId: string): void {
    afterNextRender(
      // After the app has put the focus on the heading of the new page.
      () =>
        setTimeout(() =>
          this.host.nativeElement.querySelector<HTMLElement>(`#game-${gameId}`)?.focus(),
        ),
      { injector: this.injector },
    );
  }
}
