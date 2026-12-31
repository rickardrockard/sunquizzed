import {
  Component,
  DestroyRef,
  Injector,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, switchMap } from 'rxjs';
import { AccountGuard } from '../account/account-guard';
import { Accounts } from '../account/accounts';
import { LoginPrompt } from '../account/login-prompt';
import { useAccountTexts } from '../account/texts';
import { LoadError } from '../api/load-error';
import { toProblem } from '../api/problem';
import { Design, DesignAnswer } from '../game/design/design';
import { DesignView } from '../game/design/design-view';
import { Points } from '../game/format';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { GameDetail, HistoryApi, Kind, PlayedQuestion } from './history-api';
import { When } from './when';
import { whoIsHere } from './who-is-here';

/** `/history/played/:gameId` and `/history/hosted/:gameId`: one finished game. */
@Component({
  selector: 'app-game-page',
  imports: [
    AccountGuard,
    DesignView,
    Icon,
    LoadError,
    LoginPrompt,
    Points,
    RouterLink,
    Shell,
    TranslatePipe,
    When,
  ],
  templateUrl: './game-page.html',
  styleUrl: './game-page.css',
  host: { '(window:online)': 'recover()' },
})
export class GamePage implements OnInit {
  /** From the route. */
  readonly kind = input.required<Kind>();
  readonly gameId = input.required<string>();

  private readonly api = inject(HistoryApi);
  private readonly accounts = inject(Accounts);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  protected readonly game = signal<GameDetail | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<unknown>(null);
  protected readonly needsLogin = signal(false);
  /** There is no such game among the user's. */
  protected readonly missing = signal(false);
  private request: Subscription | null = null;
  /** Whether a name in a hosted game is gone, which the page then explains. */
  protected readonly cleared = computed(
    () => !!this.game()?.players?.some((player) => player.nickname === undefined),
  );

  constructor() {
    useAccountTexts();
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.game.set(null);
    this.error.set(null);
    this.needsLogin.set(false);
    this.missing.set(false);
    this.loading.set(true);
    // Who is here comes first, so that what is shown was not fetched for someone before them.
    this.request = whoIsHere(this.accounts, this.injector)
      .pipe(
        switchMap(() => this.api.game(this.kind(), this.gameId())),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (game) => {
          this.loading.set(false);
          this.game.set(game);
        },
        error: (error: unknown) => {
          this.loading.set(false);
          const { code } = toProblem(error);
          if (code === 'login_required') {
            this.needsLogin.set(true);
          } else if (code === 'result_not_found' || code === 'malformed_request') {
            // A malformed id in the address names no game either.
            this.missing.set(true);
          } else {
            this.error.set(error);
          }
        },
      });
  }

  protected recover(): void {
    if (this.error()) {
      this.load();
    }
  }

  protected firstText(design: Design): string | undefined {
    return design.rows
      .flat()
      .flatMap((area) => area.blocks)
      .find((block) => block.text)?.text;
  }

  protected answered(question: PlayedQuestion) {
    return (question.answer ?? null) as DesignAnswer | null;
  }
}
