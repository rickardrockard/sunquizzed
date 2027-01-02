import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AccountGuard } from '../account/account-guard';
import { Accounts } from '../account/accounts';
import { LoginLink } from '../account/login-link';
import { LoginPrompt } from '../account/login-prompt';
import { LoadError } from '../api/load-error';
import { Problem, asksForReload, toProblem } from '../api/problem';
import { focusIsElsewhere } from '../focus';
import { GameStarter } from '../game/game-starter';
import { GameTokens } from '../game/game-tokens';
import { MyGames } from '../game/my-games';
import { RunningGame, RunningGames } from '../game/running-games';
import { PracticeApi } from '../practice/practice-api';
import { lastLogout } from '../play/join-draft';
import { PracticeBest } from '../practice/practice-best';
import { usePracticeTexts } from '../practice/texts';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { changed } from './changed';
import { Quiz, QuizApi, QuizSummary, questionCount } from './quiz-api';
import { ReadyApi, ReadyQuiz } from './ready-api';
import { ReadyIslands } from './ready-islands';
import { useQuizTexts } from './texts';
import { RejectedTitle, TitleForm, titleFault } from './title-form';

/**
 * The one quiz that is being renamed or deleted, as the host saw it when opening.
 * The list may be fetched again meanwhile; a change must still be made against this version.
 */
interface Action {
  kind: 'rename' | 'delete';
  quiz: QuizSummary;
}

interface Notice {
  key: string;
  params?: Record<string, string>;
}

@Component({
  selector: 'app-quiz-list-page',
  imports: [
    AccountGuard,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    PracticeBest,
    ReadyIslands,
    RouterLink,
    Shell,
    TitleForm,
    TranslatePipe,
  ],
  templateUrl: './quiz-list-page.html',
  styles: `
    .quiz-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    /* On a narrow screen the actions get a line of their own, together. */
    .quiz-row > .grow {
      flex-basis: 14rem;
    }
    .quiz-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .links {
      gap: var(--space-1);
    }
    h2 a {
      display: inline-flex;
      align-items: center;
      min-height: var(--size-target);
    }
  `,
  host: { '(window:online)': 'recover()' },
})
export class QuizListPage {
  private readonly api = inject(QuizApi);
  private readonly starter = inject(GameStarter);
  private readonly readyApi = inject(ReadyApi);
  private readonly practiceApi = inject(PracticeApi);
  private readonly router = inject(Router);
  private readonly tokens = inject(GameTokens);
  private readonly myGames = inject(MyGames);
  /** The games under way that this browser hosts, each in the bar at the bottom. */
  protected readonly running = signal<RunningGame[]>([]);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly generation = signal(0);
  protected readonly quizzes = this.api.list(this.generation);

  /** The quizzes that come with the app. */
  protected readonly ready = this.readyApi.list();
  /** The best results of practising, fetched for this user. A failure shows none. */
  protected readonly best = rxResource({
    params: () => this.generation(),
    stream: () => this.practiceApi.best(),
  });
  /** The one being played or copied, and why the last one could not be. */
  protected readonly taking = signal<string | null>(null);
  protected readonly readyProblem = signal<Problem | null>(null);

  protected readonly newTitle = signal('');
  protected readonly creating = signal(false);
  protected readonly asksForReload = asksForReload;
  protected readonly createProblem = signal<Problem | null>(null);
  protected readonly createRejected = signal<RejectedTitle | null>(null);

  protected readonly action = signal<Action | null>(null);
  /** A rename that "no such quiz" closed, which may only have been somebody else's answer. */
  private readonly interrupted = signal<Action | null>(null);
  protected readonly draft = signal('');
  /** Says what the open action is waiting for; other actions wait for it too. */
  protected readonly pending = signal<string | null>(null);
  protected readonly actionProblem = signal<Problem | null>(null);
  /** The server has a newer version than the action was opened with. */
  protected readonly stale = signal(false);
  protected readonly renameRejected = signal<RejectedTitle | null>(null);

  protected readonly notice = signal<Notice | null>(null);
  /** The quiz a game is being started of, and why the last one could not be. */
  protected readonly starting = signal<string | null>(null);
  protected readonly startProblem = signal<{ id: string; problem: Problem } | null>(null);

  /**
   * The quizzes to show: those of the server, and the one with an open action even if a newer
   * list no longer has it, so that the panel and what was typed stay.
   */
  protected readonly shown = computed(() => {
    const quizzes = this.quizzes.hasValue() ? this.quizzes.value() : [];
    const missing = this.missing();
    return missing ? [...quizzes, missing] : quizzes;
  });
  /**
   * The open or interrupted action may be about somebody else's quiz: it is from before the list
   * was fetched anew, and stays only if the new list has that quiz.
   */
  private readonly doubted = signal(false);
  /**
   * How many times the list may have turned out to be somebody else's: an answer to what was sent
   * before is not for this list.
   */
  private owners = 0;
  /** A new title and the quizzes that were listed when it was typed, until the new list is here. */
  private held: { title: string; listed: string[] } | null = null;
  protected readonly missing = computed(() => {
    const quiz = this.action()?.quiz;
    return quiz &&
      this.quizzes.hasValue() &&
      !this.quizzes.value().some((other) => other.id === quiz.id)
      ? quiz
      : null;
  });

  private readonly loginRefused = computed(() => {
    const error = this.quizzes.error();
    return !!error && toProblem(error).code === 'login_required';
  });
  /**
   * The list was refused, and there was nothing typed that the login prompt would take the place
   * of. Decided when the answer comes: the page does not change under someone who is typing.
   */
  protected readonly needsLogin = computed(
    () => this.loginRefused() && untracked(() => !this.unsaved()),
  );
  /** Refused, but the page stays for what was typed: the login is made in a new tab. */
  protected readonly loginInNewTab = computed(() => this.loginRefused() && !this.needsLogin());

  private readonly createForm = viewChild.required<TitleForm>('createForm');
  private readonly renameForm = viewChild<TitleForm>('renameForm');
  private readonly language = inject(TranslateService).currentLang;

  constructor() {
    useQuizTexts();
    usePracticeTexts();
    effect(() => {
      if (this.doubted() && this.quizzes.hasValue()) {
        untracked(() => this.dropUnlisted(this.quizzes.value()!));
      }
    });
    const stop = inject(RunningGames).find((game) => this.addRunning(game));
    this.destroyRef.onDestroy(stop);
    // Those that the user started elsewhere, asked for once it is known who this is.
    const accounts = inject(Accounts);
    let asked: string | null = null;
    effect(() => {
      const account = accounts.state();
      const username = account.kind === 'user' ? account.username : null;
      untracked(() => {
        if (username !== null && username !== asked) {
          asked = username;
          this.findAccountGames();
        }
      });
    });
  }

  private addRunning(game: RunningGame): void {
    this.running.update((games) =>
      games.some((each) => each.pin === game.pin) ? games : [...games, game],
    );
  }

  private findAccountGames(): void {
    const since = lastLogout();
    this.myGames
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (games) => {
          for (const game of games) {
            if (game.role === 'host' && this.myGames.keep(game, since)) {
              this.addRunning({ pin: game.pin, shownPin: game.shownPin, title: game.title });
            }
          }
        },
        // Those of this browser are found anyway, and the start page says why it cannot tell.
        error: () => undefined,
      });
  }

  /** A title typed and not yet sent, which leaving would lose. */
  protected unsaved(): boolean {
    const action = this.action() ?? this.interrupted();
    return (
      this.newTitle().trim() !== '' ||
      (action?.kind === 'rename' && this.draft() !== action.quiz.title)
    );
  }

  /** The owner is logged in again. */
  protected back(): void {
    this.forgetGames();
    const interrupted = this.interrupted();
    if (interrupted && !this.action()) {
      this.action.set(interrupted);
      this.notice.set(null);
    }
    this.interrupted.set(null);
    this.quizzes.reload();
    this.best.reload();
  }

  /**
   * The list may be somebody else's: it goes at once, and is fetched again. So do the titles in
   * what was said about it. A typed rename waits for the new list.
   */
  protected fetchAnew(): void {
    this.forgetGames();
    this.notice.set(null);
    this.owners++;
    // Out of sight until the new list says whose this is.
    this.held ??= {
      title: this.newTitle(),
      listed: this.quizzes.hasValue() ? this.quizzes.value().map((quiz) => quiz.id) : [],
    };
    this.newTitle.set('');
    this.createProblem.set(null);
    if (!this.unsaved()) {
      this.action.set(null);
    }
    this.doubted.set(true);
    this.generation.update((generation) => generation + 1);
  }

  /** A quiz that the new list lacks is gone, or not this user's: nothing of it is shown. */
  private dropUnlisted(quizzes: QuizSummary[]): void {
    const unlisted = (action: Action | null) =>
      !!action && !quizzes.some((quiz) => quiz.id === action.quiz.id);
    if (unlisted(this.action())) {
      this.action.set(null);
    }
    if (unlisted(this.interrupted())) {
      this.interrupted.set(null);
    }
    this.doubted.set(false);
    // A quiz in both lists: the same user, who gets back what was typed.
    const { title, listed } = this.held ?? { title: '', listed: [] };
    this.held = null;
    if (!this.newTitle() && quizzes.some((quiz) => listed.includes(quiz.id))) {
      this.newTitle.set(title);
    }
  }

  private forgetGames(): void {
    this.running.update((games) => games.filter((game) => this.tokens.get('host', game.pin)));
  }

  /** When a quiz was last changed, which also tells quizzes with the same title apart. */
  protected changed(updatedAt: string) {
    return changed(updatedAt, this.language() ?? 'en');
  }

  protected create(title: string): void {
    if (this.creating() || this.quizzes.isLoading()) {
      return;
    }
    this.creating.set(true);
    this.createProblem.set(null);
    this.notice.set(null);
    const owners = this.owners;
    this.api
      .create(title)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (quiz) => {
          this.creating.set(false);
          if (owners !== this.owners) {
            this.refetch();
            return;
          }
          // Not what the host has typed while waiting.
          if (this.newTitle() === title) {
            this.newTitle.set('');
            this.createForm().reset();
          }
          this.put(summarize(quiz));
          this.notice.set({ key: 'quizzes.created', params: { title: quiz.title } });
        },
        error: (error: unknown) => {
          this.creating.set(false);
          if (owners !== this.owners) {
            this.refetch();
            return;
          }
          const problem = toProblem(error);
          const rejected = titleFault(problem);
          if (rejected) {
            this.createRejected.set({ title, error: rejected });
            if (!focusIsElsewhere(this.createForm().element)) {
              this.createForm().focus();
            }
            return;
          }
          this.createProblem.set(problem);
          // The quiz may exist although the answer was lost. Look, never send it again. Not after
          // a refusal for want of a login: the list would be refused too, and take the page along.
          if (problem.code !== 'login_required') {
            this.refetch();
          }
        },
      });
  }

  protected practise({ id, questionCount }: QuizSummary): void {
    if (!this.starting() && !this.pending() && questionCount) {
      void this.router.navigate(['/quizzes', id, 'practice']);
    }
  }

  protected share({ id, questionCount }: QuizSummary): void {
    if (!this.starting() && !this.pending() && questionCount) {
      void this.router.navigate(['/quizzes', id, 'share']);
    }
  }

  protected practiseReady({ id }: ReadyQuiz, smallIslands: boolean): void {
    void this.router.navigate(['/practice', id], {
      queryParams: smallIslands ? {} : { smallIslands: false },
    });
  }

  protected startGame({ id, questionCount }: QuizSummary): void {
    if (this.starting() || this.pending() || !questionCount) {
      return;
    }
    this.starting.set(id);
    this.startProblem.set(null);
    this.notice.set(null);
    this.starter
      .start(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error: unknown) => {
          this.starting.set(null);
          const problem = toProblem(error);
          if (problem.code !== 'quiz_not_found') {
            this.startProblem.set({ id, problem });
            return;
          }
          const move = !focusIsElsewhere(this.panel(id));
          const place = this.shown().findIndex((quiz) => quiz.id === id);
          this.remove(id);
          this.notice.set({ key: problem.key });
          if (move) {
            this.focusPlace(place);
          }
        },
      });
  }

  protected playReady({ id }: ReadyQuiz, smallIslands: boolean): void {
    if (this.taking()) {
      return;
    }
    this.taking.set(id);
    this.readyProblem.set(null);
    this.notice.set(null);
    this.readyApi
      .play(id, smallIslands)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error: unknown) => {
          this.taking.set(null);
          this.readyProblem.set(toProblem(error));
        },
      });
  }

  protected copyReady({ id }: ReadyQuiz, smallIslands: boolean): void {
    if (this.taking()) {
      return;
    }
    this.taking.set(id);
    this.readyProblem.set(null);
    this.notice.set(null);
    this.readyApi
      .copy(id, smallIslands)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (quiz) => {
          this.taking.set(null);
          this.put(summarize(quiz));
          this.notice.set({ key: 'quizzes.ready.copied', params: { title: quiz.title } });
        },
        error: (error: unknown) => {
          this.taking.set(null);
          const problem = toProblem(error);
          this.readyProblem.set(problem);
          // The copy may exist although the answer was lost.
          if (problem.code !== 'login_required') {
            this.refetch();
          }
        },
      });
  }

  protected tryQuiz({ id, questionCount }: QuizSummary): void {
    if (!this.starting() && !this.pending() && questionCount) {
      void this.router.navigate(['/quizzes', id, 'try']);
    }
  }

  protected startRename(quiz: QuizSummary): void {
    if (!this.start({ kind: 'rename', quiz })) {
      return;
    }
    this.draft.set(quiz.title);
    this.afterRender(() => this.renameForm()?.focus());
  }

  protected startDelete(quiz: QuizSummary): void {
    if (!this.start({ kind: 'delete', quiz })) {
      return;
    }
    this.focusElement(`cancel-${quiz.id}`);
  }

  protected cancel(): void {
    const action = this.action();
    if (!action || this.pending()) {
      return;
    }
    const missing = this.missing();
    this.action.set(null);
    if (missing) {
      this.focusHeading();
    } else {
      this.focusElement(`${action.kind}-${action.quiz.id}`);
    }
  }

  protected rename({ id, version }: QuizSummary, title: string): void {
    this.send(
      'quizzes.saving',
      this.api.rename(id, version, title),
      (renamed) => {
        this.put(summarize(renamed));
        this.notice.set({ key: 'quizzes.renamed', params: { title: renamed.title } });
        const move = !focusIsElsewhere(this.panel(id));
        this.action.set(null);
        if (move) {
          this.focusElement(`rename-${id}`);
        }
      },
      { title },
    );
  }

  protected delete({ id, version, title }: QuizSummary): void {
    this.send('quizzes.saving', this.api.delete(id, version), () => {
      const move = !focusIsElsewhere(this.panel(id));
      this.action.set(null);
      const place = this.shown().findIndex((quiz) => quiz.id === id);
      this.remove(id);
      this.notice.set({ key: 'quizzes.deleted', params: { title } });
      if (move) {
        this.focusPlace(place);
      }
    });
  }

  protected loadLatest(): void {
    const action = this.action();
    if (!action || this.pending()) {
      return;
    }
    // The button that was pressed disappears.
    this.host.nativeElement
      .querySelector<HTMLElement>(`#${CSS.escape(`cancel-${action.quiz.id}`)}`)
      ?.focus();
    this.send(
      'quizzes.loadingLatest',
      this.api.latest(action.quiz.id),
      (quiz) => {
        const latest = summarize(quiz);
        this.put(latest);
        this.action.set({ kind: action.kind, quiz: latest });
        this.stale.set(false);
        this.notice.set({ key: 'quizzes.latestLoaded', params: { title: latest.title } });
      },
      { reads: true },
    );
  }

  protected retry(): void {
    this.focusHeading();
    this.quizzes.reload();
  }

  protected recover(): void {
    if (this.quizzes.error()) {
      this.quizzes.reload();
    }
  }

  /** Not while a request is under way: its answer belongs to the open quiz. */
  private start(action: Action): boolean {
    if (this.pending()) {
      return false;
    }
    this.action.set(action);
    this.interrupted.set(null);
    this.actionProblem.set(null);
    this.stale.set(false);
    this.renameRejected.set(null);
    this.notice.set(null);
    return true;
  }

  /**
   * Sends a request of the open action. `title` is set when it is a new title, and `reads` when
   * the request changes nothing.
   */
  private send<T>(
    waiting: string,
    request: Observable<T>,
    done: (result: T) => void,
    { title, reads }: { title?: string; reads?: boolean } = {},
  ): void {
    const action = this.action();
    if (!action || this.pending()) {
      return;
    }
    this.pending.set(waiting);
    this.actionProblem.set(null);
    this.notice.set(null);
    const oldCreateProblem = this.createProblem();
    const owners = this.owners;
    const outdated = () => {
      if (owners === this.owners) {
        return false;
      }
      this.action.set(null);
      this.refetch();
      return true;
    };
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result) => {
        this.pending.set(null);
        if (outdated()) {
          return;
        }
        // Outdated by this success, unless it appeared while waiting and is still news.
        if (!reads && this.createProblem() === oldCreateProblem) {
          this.createProblem.set(null);
        }
        done(result);
      },
      error: (error: unknown) => {
        this.pending.set(null);
        if (outdated()) {
          return;
        }
        const problem = toProblem(error);
        const rejected = titleFault(problem);
        if (title !== undefined && rejected) {
          this.renameRejected.set({ title, error: rejected });
          if (!focusIsElsewhere(this.panel(action.quiz.id))) {
            this.renameForm()?.focus();
          }
        } else if (problem.code === 'quiz_not_found') {
          this.gone(action.quiz.id);
        } else {
          this.actionProblem.set(problem);
          if (problem.code === 'quiz_changed') {
            this.stale.set(true);
          }
        }
      },
    });
  }

  /** The quiz of the open action was deleted by someone else. */
  private gone(id: string): void {
    const move = !focusIsElsewhere(this.panel(id));
    const action = this.action();
    this.interrupted.set(action?.kind === 'rename' ? action : null);
    this.action.set(null);
    const place = this.shown().findIndex((quiz) => quiz.id === id);
    this.remove(id);
    this.notice.set({ key: 'errors.quiz_not_found' });
    if (move) {
      this.focusPlace(place);
    }
  }

  /** The list item of a quiz. */
  private panel(id: string): Element | null {
    return this.host.nativeElement.querySelector(`[data-quiz="${CSS.escape(id)}"]`);
  }

  /** Fetches the list again, also when a fetch that may be too old is under way. */
  private refetch(): void {
    if (!this.quizzes.isLoading()) {
      this.quizzes.reload();
    } else if (this.quizzes.hasValue()) {
      this.quizzes.set(this.quizzes.value());
      this.quizzes.reload();
    } else {
      this.generation.update((generation) => generation + 1);
    }
  }

  /** Shows a quiz the server has just returned, first because it changed last. */
  private put(quiz: QuizSummary): void {
    this.changeList((quizzes) => [quiz, ...quizzes.filter((other) => other.id !== quiz.id)]);
  }

  private remove(id: string): void {
    this.changeList((quizzes) => quizzes.filter((quiz) => quiz.id !== id));
  }

  private changeList(change: (quizzes: QuizSummary[]) => QuizSummary[]): void {
    if (!this.quizzes.hasValue()) {
      this.refetch();
      return;
    }
    const wasLoading = this.quizzes.isLoading();
    this.quizzes.update((quizzes) => change(quizzes ?? []));
    // Changing the value cancels a fetch under way, so start it again.
    if (wasLoading) {
      this.quizzes.reload();
    }
  }

  private focusHeading(): void {
    this.host.nativeElement.querySelector<HTMLElement>('h1')?.focus();
  }

  /** The quiz that took the place of one that is gone, so that the host stays where they were. */
  private focusPlace(place: number): void {
    this.afterRender(() => {
      const links = this.host.nativeElement.querySelectorAll<HTMLElement>('.quizzes h2 a');
      const link = links[Math.min(Math.max(place, 0), links.length - 1)];
      if (link) {
        link.focus();
      } else {
        this.focusHeading();
      }
    });
  }

  private focusElement(id: string): void {
    this.afterRender(() =>
      this.host.nativeElement.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.focus(),
    );
  }

  private afterRender(callback: () => void): void {
    afterNextRender(callback, { injector: this.injector });
  }
}

function summarize({ id, title, version, updatedAt, questions }: Quiz): QuizSummary {
  return { id, title, version, updatedAt, questionCount: questionCount(questions) };
}
