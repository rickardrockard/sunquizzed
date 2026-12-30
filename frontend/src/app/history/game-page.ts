import { NgComponentOutlet } from '@angular/common';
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
import { Subscription, forkJoin, of, switchMap } from 'rxjs';
import { AccountGuard } from '../account/account-guard';
import { Accounts } from '../account/accounts';
import { LoginPrompt } from '../account/login-prompt';
import { useAccountTexts } from '../account/texts';
import { LoadError } from '../api/load-error';
import { toProblem } from '../api/problem';
import { options } from '../game/blocks/choice';
import { QuestionMedia } from '../game/blocks/question-media';
import { Design, DesignAnswer, DesignSolution } from '../game/design/design';
import { DesignView } from '../game/design/design-view';
import { liveContent } from '../game/blocks/registry';
import { Points } from '../game/format';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { FixedType, GameDetail, HistoryApi, Kind, PlayedQuestion } from './history-api';
import { review } from './reviews';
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
    NgComponentOutlet,
    Points,
    QuestionMedia,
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
  /** The history does not say which type a question is of: see `typeId`. */
  private readonly fixed = signal<FixedType[]>([]);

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
        switchMap(() =>
          forkJoin({
            game: this.api.game(this.kind(), this.gameId()),
            // Before any option is shown: without them "True" would read as it is stored.
            types: this.kind() === 'played' ? this.api.fixedTypes() : of([]),
          }),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ game, types }) => {
          this.loading.set(false);
          this.fixed.set(types);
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

  protected solution(question: PlayedQuestion) {
    return question.solution as DesignSolution | undefined;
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

  protected content(question: PlayedQuestion) {
    // Files are shown under the heading, by `app-question-media`.
    return (question.content ?? [])
      .filter((block) => block.block !== 'media')
      .map((block) => ({ block, component: liveContent(block.block) }));
  }

  protected review(question: PlayedQuestion) {
    return review(question.input!.block);
  }

  protected inputs(question: PlayedQuestion) {
    return {
      definition: question.input!,
      typeId: this.typeId(question),
      solution: question.solution,
      answer: question.answer,
    };
  }

  /** The type that fixes exactly these options, so that "True" reads in the app's language. */
  private typeId(question: PlayedQuestion): string {
    const listed = JSON.stringify(options(question.input!).map(({ id, text }) => [id, text]));
    const type = this.fixed().find(
      (type) => JSON.stringify(type.options.map(({ id, text }) => [id, text])) === listed,
    );
    return type?.id ?? '';
  }
}
