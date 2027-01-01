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
import { GameDetail, HistoryApi, HostedQuestion, Kind, PlayedQuestion } from './history-api';
import { When } from './when';
import { whoIsHere } from './who-is-here';
import { askParts, ownPoints } from '../game/design/parts';
import { Worth } from '../game/design/worth';

/**
 * A question's row and what it opens to: the row says the question's text, which is then left out
 * below. A clue is not: it belongs among the others.
 */
function headed(design: Design): { title: string | undefined; below: Design } {
  const options = new Set(design.asks.flatMap((ask) => ask.blocks));
  const texts = design.rows
    .flat()
    .flatMap((area) => area.blocks)
    .filter((block) => block.text && !options.has(block.id));
  const heading = texts.find((block) => !block.step);
  const rows = design.rows.map((row) =>
    row
      .map((area) => ({ ...area, blocks: area.blocks.filter((block) => block !== heading) }))
      .filter((area) => area.blocks.length),
  );
  return {
    title: (heading ?? texts[0])?.text,
    below: { ...design, rows: rows.filter((row) => row.length) },
  };
}

/** `/history/played/:gameId` and `/history/hosted/:gameId`: one finished game. */
@Component({
  selector: 'app-game-page',
  imports: [
    Worth,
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

  protected readonly played = computed(
    () => (this.kind() === 'played' ? (this.game()?.questions as PlayedQuestion[]) : []) ?? [],
  );
  protected readonly hosted = computed(() =>
    (this.kind() === 'hosted' ? ((this.game()?.questions ?? []) as HostedQuestion[]) : []).map(
      (question) => ({ ...question, ...headed(question.design) }),
    ),
  );
  /** The questions that have been opened: a design is made for those only. */
  protected readonly opened = signal<ReadonlySet<number>>(new Set());

  constructor() {
    useAccountTexts();
  }

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.game.set(null);
    this.opened.set(new Set());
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

  protected open(number: number, event: Event): void {
    if ((event.target as HTMLDetailsElement).open) {
      this.opened.update((opened) => new Set(opened).add(number));
    }
  }

  /** Whole percent, which says neither all nor nothing of what is neither. */
  protected percent(share: number): number {
    const rounded = Math.round(share * 100);
    return share > 0 && share < 1 ? Math.min(99, Math.max(1, rounded)) : rounded;
  }

  /** Whether it has something that takes the height it is given: a picture, a map or a scale. */
  protected firstText(design: Design): string | undefined {
    return design.rows
      .flat()
      .flatMap((area) => area.blocks)
      .find((block) => block.text)?.text;
  }

  /** With points of their own: how many of the parts were right. */
  protected tally({ design, shares, answer }: PlayedQuestion) {
    if (!ownPoints(design) || answer === undefined) {
      return null;
    }
    // By ask, and by block where the ask has several parts; a number where it is one value.
    // A missed one is left out.
    const right = Object.values(shares ?? {})
      .flatMap((share) => (typeof share === 'number' ? [share] : Object.values(share)))
      .filter((share) => share > 0).length;
    const count = design.asks.reduce((sum, ask) => sum + askParts(design, ask), 0);
    return { right, count };
  }

  protected answered(question: PlayedQuestion) {
    return (question.answer ?? null) as DesignAnswer | null;
  }
}
