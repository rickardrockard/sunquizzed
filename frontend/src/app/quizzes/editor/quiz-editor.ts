import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormRoot, form } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AccountGuard } from '../../account/account-guard';
import { Accounts } from '../../account/accounts';
import { LoginLink } from '../../account/login-link';
import { LoginPrompt } from '../../account/login-prompt';
import { LoadError } from '../../api/load-error';
import { FieldError, Problem, asksForReload, fieldErrorKey, toProblem } from '../../api/problem';
import { focusIsElsewhere } from '../../focus';
import { GameStarter } from '../../game/game-starter';
import { Timing } from '../../game/game-state';
import { Icon } from '../../ui/icon';
import { watchSight } from '../../ui/scroll';
import { Shell } from '../../ui/shell';
import { randomUuid } from '../../uuid';
import {
  Playback,
  Question,
  Quiz,
  QuizApi,
  isPage,
  questionCount,
  questionNumbers,
} from '../quiz-api';
import { RejectedTitle, TitleForm, titleFault } from '../title-form';
import {
  Suggestion,
  declinedPages,
  keepDeclined,
  suggestedPage,
  suggestions,
} from './page-suggestion';
import { PlaybackChoice } from './playback-choice';
import { VideoSizeNote, videosOf } from './video-size-note';
import { QuestionSummary } from './question-summary';
import { TimingChoice, defaultPoints } from './timing-choice';
import { Help } from '../../help/help';

const MAX_QUESTIONS = 100;

interface Notice {
  key: string;
  params?: Record<string, unknown>;
  /** Why something could not be done, rather than that it was. */
  warning?: boolean;
}

interface QuizChange {
  what: 'title' | 'timing' | 'playback';
  version: number;
}

/** The id of the button that opens the panel of a change. */
function opener({ what }: QuizChange): string {
  return what === 'title' ? 'rename-quiz' : `change-${what}`;
}

/** The question the host is asked about deleting, as it looked when asked. */
interface Deletion {
  question: Question;
  version: number;
}

/**
 * The questions of one quiz, as the server last sent it: their order, deleting one, and the quiz's
 * own title and settings. A question is made and changed in the studio. Only one request that
 * changes or reads the quiz is under way at a time.
 */
@Component({
  selector: 'app-quiz-editor',
  imports: [
    Help,
    AccountGuard,
    FormRoot,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    NgTemplateOutlet,
    PlaybackChoice,
    VideoSizeNote,
    QuestionSummary,
    RouterLink,
    Shell,
    TimingChoice,
    TitleForm,
    TranslatePipe,
  ],
  templateUrl: './quiz-editor.html',
  styleUrl: './quiz-editor.css',
  host: { '(window:online)': 'recover()' },
})
export class QuizEditor {
  readonly quizId = input.required<string>();

  private readonly api = inject(QuizApi);
  protected readonly videosOf = videosOf;
  private readonly starter = inject(GameStarter);
  private readonly router = inject(Router);
  /** Why no game could be started. */
  protected readonly startProblem = signal<Problem | null>(null);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly accounts = inject(Accounts);

  private readonly generation = signal(0);
  protected readonly quiz = this.api.quiz(() => {
    this.generation();
    return this.quizId();
  });

  /** The quiz was refused: nobody is logged in. */
  protected readonly needsLogin = computed(() => {
    const error = this.quiz.error();
    return !!error && toProblem(error).code === 'login_required';
  });

  protected readonly deletion = signal<Deletion | null>(null);
  /** Says what is being waited for. */
  protected readonly pending = signal<string | null>(null);
  private readonly writing = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  /**
   * The quiz shown may be older than the server's: a change was refused for that reason, or may
   * have been saved without an answer saying so. Only a quiz from the server ends this.
   */
  protected readonly stale = signal(false);
  protected readonly notice = signal<Notice | null>(null);
  protected readonly gone = signal(false);
  /** The question whose move or deletion failed: what went wrong is then said in the bottom bar. */
  protected readonly inBar = signal<string | null>(null);
  /**
   * What of the quiz itself is being changed, its title or its timing, and the quiz version that
   * the change is based on.
   */
  protected readonly changing = signal<QuizChange | null>(null);
  protected readonly newTiming = signal<Timing>('speed');
  protected readonly timingForm = form(this.newTiming, {
    submission: { action: async () => this.saveTiming() },
  });
  protected readonly newPlayback = signal<Playback>('host');
  protected readonly playbackForm = form(this.newPlayback, {
    submission: { action: async () => this.savePlayback() },
  });
  protected readonly newTitle = signal('');
  protected readonly titleRejected = signal<RejectedTitle | null>(null);
  private readonly titleForm = viewChild(TitleForm);
  /** A change that "no such quiz" closed, which may only have been somebody else's answer. */
  protected readonly interrupted = signal<QuizChange | null>(null);
  /** The change told of in the bottom bar may have been made although it failed. */
  private readonly unsure = signal(false);

  /** What saving the chosen timing does to the points of the questions, if anything. */
  protected readonly pointsChange = computed(() => {
    const quiz = this.quiz.hasValue() ? this.quiz.value() : null;
    if (!quiz) {
      return null;
    }
    const from = defaultPoints(quiz.timing);
    const to = defaultPoints(this.newTiming());
    // The server leaves the points by number right as they are.
    const count = quiz.questions.filter(
      (question) => question.maxPoints === from && !question.design.pointsByCount,
    ).length;
    if (from === to || !count) {
      return null;
    }
    const language = this.translate.currentLang() ?? 'en';
    return {
      key: `editor.pointsChange.${to === 1 ? 'toOne' : 'toMany'}${count === 1 ? 'One' : ''}`,
      params: { count, points: (to === 1 ? from : to).toLocaleString(language) },
    };
  });
  protected readonly quizTiming = computed(() =>
    this.quiz.hasValue() ? this.quiz.value().timing : 'speed',
  );
  /** Of each entry, by its place: info pages have none. */
  protected readonly numbers = computed(() =>
    this.quiz.hasValue() ? questionNumbers(this.quiz.value().questions) : [],
  );
  protected readonly count = computed(() =>
    this.quiz.hasValue() ? questionCount(this.quiz.value().questions) : 0,
  );
  protected readonly isPage = isPage;
  /** Where "No thanks" is kept: by user and quiz. Null until the user is known. */
  private readonly declinedKey = computed(() => {
    const account = this.accounts.state();
    return account.kind === 'user'
      ? `sunquizzed.noPage.${this.quizId()}.${account.username}`
      : null;
  });
  /** What was declined while the page is open, which holds also without storage. */
  private readonly declinedNow = signal<string[]>([]);
  /**
   * Questions whose line went with another one's "No thanks" and keeps its room: it was above the
   * press, which nothing may move under. Until the quiz changes.
   */
  protected readonly held = linkedSignal({
    source: () => (this.quiz.hasValue() ? this.quiz.value().version : 0),
    computation: () => new Set<string>(),
  });
  /** Before each entry, the info page that is suggested there, or null. */
  protected readonly suggested = computed(() => {
    const key = this.declinedKey();
    // Not before the user is known: a line that then went would move what is below it.
    if (key === null || !this.quiz.hasValue()) {
      return [];
    }
    const declined = new Set([...declinedPages(key), ...this.declinedNow()]);
    const { questions, timing } = this.quiz.value();
    return suggestions(questions, timing).map((suggestion) =>
      suggestion && declined.has(suggestion.said) ? null : suggestion,
    );
  });
  protected readonly full = computed(
    () => this.quiz.hasValue() && this.quiz.value().questions.length >= MAX_QUESTIONS,
  );

  /** Why no question can be added now: the id of the text that says so. */
  protected addReason(): string | null {
    if (this.changing()) {
      return 'one-at-a-time';
    }
    if (this.stale()) {
      return 'load-first';
    }
    return this.full() ? 'cannot-add' : null;
  }

  protected addBlocked(): boolean {
    return this.pending() !== null || this.addReason() !== null;
  }

  /** Where an entry stands among questions and pages, from 0; -1 when it is gone. */
  private placeOf(id: string | null): number {
    return this.quiz.hasValue()
      ? this.quiz.value().questions.findIndex((question) => question.id === id)
      : -1;
  }

  /** Something typed, or a change on its way, that leaving would lose or leave unknown. */
  unsaved(): boolean {
    // A quiz that could not be fetched has no value to read.
    const quiz = this.quiz.hasValue() ? this.quiz.value() : null;
    const what = this.changing()?.what;
    const changed =
      (what === 'title' && quiz?.title !== this.newTitle()) ||
      (what === 'timing' && quiz?.timing !== this.newTiming()) ||
      (what === 'playback' && quiz?.playback !== this.newPlayback());
    return this.writing() || changed;
  }

  confirmLeave(): boolean {
    return !this.unsaved() || window.confirm(this.translate.instant('editor.leave'));
  }

  /** Deleting it may then delete the file too. */
  protected hasFile({ design }: Question): boolean {
    return design.rows.flat().some((area) => area.blocks.some((block) => !!block.file));
  }

  /** Why no game can be started now: the id of the text that says so. */
  protected startReason(): string | null {
    if (this.changing() || this.deletion()) {
      return 'one-at-a-time';
    }
    return questionCount(this.quiz.value()?.questions ?? []) ? null : 'no-questions';
  }

  protected startGame(): void {
    if (this.pending() || this.startReason()) {
      this.explain(this.startReason());
      return;
    }
    this.clearMessages();
    this.startProblem.set(null);
    this.pending.set('quizzes.starting');
    this.starter
      .start(this.quizId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error: unknown) => {
          this.pending.set(null);
          const problem = toProblem(error);
          if (problem.code === 'quiz_not_found') {
            this.gone.set(true);
            this.focusElement('quiz-gone');
          } else {
            this.startProblem.set(problem);
          }
        },
      });
  }

  protected tryQuiz(): void {
    if (this.pending() || this.startReason()) {
      this.explain(this.startReason());
      return;
    }
    void this.router.navigate(['/quizzes', this.quizId(), 'try']);
  }

  protected renameReason(): string | null {
    const busy = this.deletion() || this.changing();
    return busy ? 'one-at-a-time' : this.stale() ? 'load-first' : null;
  }

  protected renameBlocked(): boolean {
    return this.pending() !== null || this.renameReason() !== null;
  }

  protected startRename(): void {
    if (this.renameBlocked()) {
      this.explain(this.renameReason());
      return;
    }
    const { title, version } = this.quiz.value()!;
    this.clearMessages();
    this.titleRejected.set(null);
    this.newTitle.set(title);
    this.changing.set({ what: 'title', version });
    this.afterRender(() => this.titleForm()?.focus());
  }

  /** Blocked for the same reasons as renaming. */
  protected startTiming(): void {
    if (this.renameBlocked()) {
      this.explain(this.renameReason());
      return;
    }
    const { timing, version } = this.quiz.value()!;
    this.clearMessages();
    this.newTiming.set(timing);
    this.changing.set({ what: 'timing', version });
    this.afterRender(() => this.focusNow('.changing input:checked'));
  }

  /** Blocked for the same reasons as renaming. */
  protected startPlayback(): void {
    if (this.renameBlocked()) {
      this.explain(this.renameReason());
      return;
    }
    const { playback, version } = this.quiz.value()!;
    this.clearMessages();
    this.newPlayback.set(playback);
    this.changing.set({ what: 'playback', version });
    this.afterRender(() => this.focusNow('.changing input:checked'));
  }

  protected cancelChange(): void {
    const change = this.changing();
    if (!change || this.pending()) {
      return;
    }
    this.close();
    this.focusElement(this.gone() ? 'quiz-gone' : opener(change));
  }

  protected rename(title: string): void {
    const change = this.changing();
    if (change?.what !== 'title') {
      return;
    }
    this.writeChange(
      change,
      this.api.rename(this.quizId(), change.version, title),
      (quiz) => ({ key: 'quizzes.renamed', params: { title: quiz.title } }),
      (problem) => {
        const rejected = titleFault(problem);
        if (!rejected) {
          return false;
        }
        this.titleRejected.set({ title, error: rejected });
        this.titleForm()?.focus();
        return true;
      },
    );
  }

  private saveTiming(): void {
    const change = this.changing();
    if (change?.what !== 'timing') {
      return;
    }
    this.writeChange(
      change,
      this.api.setTiming(this.quizId(), change.version, this.newTiming()),
      () => ({ key: 'editor.timingSaved' }),
    );
  }

  private savePlayback(): void {
    const change = this.changing();
    if (change?.what !== 'playback') {
      return;
    }
    this.writeChange(
      change,
      this.api.setPlayback(this.quizId(), change.version, this.newPlayback()),
      () => ({ key: 'editor.playbackSaved' }),
    );
  }

  /** A change of the quiz itself, from the panel under its title. */
  private writeChange(
    change: QuizChange,
    request: Observable<Quiz>,
    saved: (quiz: Quiz) => Notice,
    explained?: (problem: Problem) => boolean,
  ): void {
    this.write(
      request,
      (quiz) => {
        const move = !focusIsElsewhere(this.host.nativeElement.querySelector('.changing'));
        this.quiz.set(quiz);
        this.close();
        this.notice.set(saved(quiz));
        if (move) {
          this.focusElement(opener(change));
        }
      },
      (problem) => {
        // The form goes with the quiz: on to the message that says so.
        const panel = this.host.nativeElement.querySelector('.changing');
        if (problem.code === 'quiz_not_found' && !focusIsElsewhere(panel)) {
          this.focusElement('quiz-gone');
        }
        return explained?.(problem) ?? false;
      },
    );
  }

  /** Says in the bottom bar, where the press was felt, why it did nothing. */
  private explain(reason: string | null): void {
    // While something is being waited for, the bar says that already.
    if (this.pending() || !reason) {
      return;
    }
    const texts: Record<string, Notice> = {
      'load-first': { key: 'editor.loadFirst' },
      'cannot-add': { key: 'editor.full', params: { max: MAX_QUESTIONS } },
      'one-at-a-time': this.changing() ? { key: this.changingFirst() } : this.answerFirst(),
      'no-questions': { key: 'editor.startNeedsQuestion' },
      first: { key: 'editor.isFirst' },
      last: { key: 'editor.isLast' },
      'page-first': { key: 'editor.pageIsFirst' },
      'page-last': { key: 'editor.pageIsLast' },
    };
    this.notice.set({ ...texts[reason], warning: true });
  }

  /** What says that the question about deleting is to be answered first. */
  protected answerFirst(): Notice {
    const question = this.deletion()?.question;
    return question && isPage(question)
      ? { key: 'editor.pageAnswerFirst' }
      : {
          key: 'editor.answerFirst',
          params: { number: this.numbers()[this.placeOf(question?.id ?? null)] },
        };
  }

  /** What says that the open panel of the quiz comes first. */
  protected changingFirst(): string {
    const texts = {
      title: 'editor.renameFirst',
      timing: 'editor.timingFirst',
      playback: 'editor.playbackFirst',
    };
    return texts[this.changing()?.what ?? 'title'];
  }

  /** To the studio, which has what a question can be begun from. */
  protected add(): void {
    // From an outdated quiz, a question that was saved after all could be written a second time.
    if (this.addBlocked() || !this.quiz.hasValue()) {
      this.explain(this.addReason());
      return;
    }
    void this.router.navigate(['/quizzes', this.quizId(), 'studio', 'new']);
  }

  /** To the studio with the two starts of an info page: before a question, or last. */
  protected addPage(before?: Question): void {
    if (this.addBlocked() || !this.quiz.hasValue()) {
      this.explain(this.addReason());
      return;
    }
    void this.router.navigate(['/quizzes', this.quizId(), 'studio', 'new'], {
      queryParams: { only: 'page', before: before?.id },
    });
  }

  /** The suggested page, at once, in the language that the host uses now. */
  protected addSuggested(question: Question, suggestion: Suggestion): void {
    if (this.addBlocked() || this.deletion() || !this.quiz.hasValue()) {
      this.explain(this.deletion() ? 'one-at-a-time' : this.addReason());
      return;
    }
    const id = randomUuid();
    const design = suggestedPage(
      suggestion,
      ({ key, params }) => this.translate.instant(key, params),
      randomUuid,
    );
    this.write(
      this.api.addQuestion(this.quizId(), this.quiz.value().version, { id, design }, question.id),
      (quiz) => {
        const move = !this.elsewhere(question.id);
        this.quiz.set(quiz);
        this.notice.set({ key: 'editor.pageAdded' });
        if (move) {
          this.focusQuestion(id);
        }
      },
      this.failedAt(question.id),
    );
  }

  /** No page that would say this, anywhere in the quiz. */
  protected decline(question: Question, { said }: Suggestion): void {
    const key = this.declinedKey()!;
    const at = this.placeOf(question.id);
    // The lines that go with this one, among them this one.
    const gone = this.suggested().flatMap((suggestion, i) =>
      suggestion?.said === said ? [i] : [],
    );
    const { questions } = this.quiz.value()!;
    this.held.update(
      (held) => new Set([...held, ...gone.filter((i) => i < at).map((i) => questions[i].id)]),
    );
    this.declinedNow.update((declined) => [...declined, said]);
    keepDeclined(key, new Set([...declinedPages(key), ...this.declinedNow()]));
    // Where more went than the one that was pressed, that is said.
    if (gone.length > 1) {
      this.notice.set({ key: 'editor.linesGone', params: { count: gone.length } });
    }
    // The button goes with the line: on to what it stood before, which is where the eyes are.
    this.afterRender(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(`[data-question="${CSS.escape(question.id)}"] h2`)
        ?.focus({ preventScroll: true }),
    );
  }

  protected edit(question: Question): void {
    if (this.changing() || this.stale()) {
      this.explain(this.changing() ? 'one-at-a-time' : 'load-first');
      return;
    }
    if (!this.pending()) {
      void this.router.navigate(['/quizzes', this.quizId(), 'studio', question.id]);
    }
  }

  protected askDelete(question: Question): void {
    if (this.changing()) {
      this.explain('one-at-a-time');
      return;
    }
    if (this.pending() || !this.quiz.hasValue()) {
      return;
    }
    this.clearMessages();
    this.deletion.set({ question, version: this.quiz.value().version });
    this.focusElement(`keep-${question.id}`);
  }

  protected keep(): void {
    const deletion = this.deletion();
    if (!deletion || this.pending()) {
      return;
    }
    this.close();
    this.focusElement(`delete-${deletion.question.id}`);
  }

  protected confirmDelete(): void {
    const deletion = this.deletion();
    if (!deletion) {
      return;
    }
    const { question, version } = deletion;
    this.write(
      this.api.deleteQuestion(this.quizId(), version, question.id),
      (quiz) => {
        const move = !this.elsewhere(question.id);
        const place = this.placeOf(question.id);
        this.quiz.set(quiz);
        this.close();
        this.notice.set({ key: isPage(question) ? 'editor.pageDeleted' : 'editor.deleted' });
        // On to the question that took its place, so that the host stays where they were.
        if (move) {
          this.focusQuestion(quiz.questions[Math.min(place, quiz.questions.length - 1)]?.id);
        }
      },
      this.failedAt(question.id),
    );
  }

  protected move(question: Question, by: -1 | 1): void {
    if (this.deletion() || this.changing()) {
      this.explain('one-at-a-time');
      return;
    }
    if (!this.quiz.hasValue()) {
      return;
    }
    const { version, questions } = this.quiz.value();
    const ids = questions.map((other) => other.id);
    const from = ids.indexOf(question.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) {
      const which = by < 0 ? 'first' : 'last';
      this.explain(isPage(question) ? `page-${which}` : which);
      return;
    }
    const passed = questions[to];
    [ids[from], ids[to]] = [ids[to], ids[from]];
    const button = `${by < 0 ? 'up' : 'down'}-${question.id}`;
    const seen = watchSight(this.host.nativeElement.querySelector(`#${CSS.escape(button)}`));
    this.write(
      this.api.orderQuestions(this.quizId(), version, ids),
      (quiz) => {
        const move = !this.elsewhere(question.id);
        const reveal = seen();
        this.quiz.set(quiz);
        this.notice.set(this.movedNotice(quiz, question, passed, by));
        // The list item moved in the page, which drops the focus.
        if (move) {
          this.showMoved(question.id, button, reveal);
        }
      },
      this.failedAt(question.id),
    );
  }

  /**
   * Where a moved entry is now. A page has no number, and a question that passes a page keeps its
   * own: they are told by what they stand beside.
   */
  private movedNotice(quiz: Quiz, moved: Question, passed: Question, by: -1 | 1): Notice {
    const at = quiz.questions.findIndex((entry) => entry.id === moved.id);
    if (isPage(moved)) {
      const numbers = questionNumbers(quiz.questions);
      const next = numbers.slice(at).find((number) => number !== null);
      // Among other pages, by which of them it is: the same words again would not be read.
      const from = numbers.reduce<number>(
        (after, number, i) => (i < at && number !== null ? i + 1 : after),
        0,
      );
      const to = numbers.findIndex((number, i) => i > at && number !== null);
      const count = (to < 0 ? numbers.length : to) - from;
      if (count > 1) {
        const key = next
          ? 'editor.pageMovedAmong'
          : questionCount(quiz.questions)
            ? 'editor.pageMovedAmongLast'
            : 'editor.pageMovedAmongPages';
        return { key, params: { place: at - from + 1, count, number: next } };
      }
      return next
        ? { key: 'editor.pageMovedBefore', params: { number: next } }
        : { key: questionCount(quiz.questions) ? 'editor.pageMovedLast' : 'editor.pageMoved' };
    }
    const number = questionNumbers(quiz.questions)[at];
    const key = !isPage(passed)
      ? 'editor.moved'
      : by < 0
        ? 'editor.movedBeforePage'
        : 'editor.movedAfterPage';
    return { key, params: { number } };
  }

  /** Fetches the quiz after a change was refused or its answer lost. Sends nothing. */
  protected loadLatest(): void {
    if (this.pending()) {
      return;
    }
    // The button that was pressed disappears. Stay with what it was about.
    const failed = this.inBar();
    // What fails from here on is the loading, which changes nothing.
    this.unsure.set(false);
    const deletion = this.deletion()?.question.id;
    if (deletion) {
      this.focusNow(`#keep-${CSS.escape(deletion)}`);
    } else if (this.changing()?.what === 'title') {
      this.titleForm()?.focus();
    } else if (this.changing()) {
      this.focusNow('.changing input:checked');
    } else if (!failed) {
      this.focusNow('h1');
    }
    this.request('quiz.loadingLatest', this.api.latest(this.quizId()), (quiz) => {
      const stayed = !focusIsElsewhere(this.host.nativeElement);
      this.quiz.set(quiz);
      this.clearMessages();
      this.notice.set({ key: 'editor.latestLoaded' });
      this.reconcileDeletion(quiz);
      this.reconcileChange(quiz);
      // Pressed in the bottom bar: back to the question it was about.
      if (failed && stayed && !deletion) {
        this.focusQuestion(failed);
      }
      // What had the focus may be closed by what was loaded.
      if (deletion && !this.deletion() && !focusIsElsewhere(this.host.nativeElement)) {
        this.focusNow('h1');
      }
    });
  }

  /** What is now stored may be what was sent, or another window's, shown above. */
  private reconcileChange(quiz: Quiz): void {
    const change = this.changing();
    if (!change) {
      return;
    }
    const { what } = change;
    const stored = {
      title: quiz.title === this.newTitle(),
      timing: quiz.timing === this.newTiming(),
      playback: quiz.playback === this.newPlayback(),
    };
    if (stored[what]) {
      this.close();
      this.notice.set(
        what === 'title'
          ? { key: 'quizzes.renamed', params: { title: quiz.title } }
          : { key: what === 'timing' ? 'editor.timingSaved' : 'editor.playbackSaved' },
      );
      this.focusElement(opener(change));
    } else {
      this.changing.set({ ...change, version: quiz.version });
    }
  }

  /** One press fetches everything that failed, also what has no button of its own yet. */
  protected retry(): void {
    this.focusNow('h1');
    this.recover();
  }

  protected recover(): void {
    if (this.quiz.error()) {
      this.quiz.reload();
    }
  }

  /**
   * The owner is logged in again. Somebody else was told that there is no such quiz: there is.
   */
  protected back(): void {
    this.gone.set(false);
    if (this.interrupted()) {
      this.changing.set(this.interrupted());
      this.interrupted.set(null);
    }
    this.recover();
  }

  /** The quiz may be somebody else's: it goes at once, and is fetched again. */
  protected fetchAnew(): void {
    this.generation.update((generation) => generation + 1);
  }

  protected readonly asksForReload = asksForReload;

  protected faultKey(fault: FieldError): string {
    return fault.pointer === '' && fault.kind === 'too_many'
      ? 'editor.full'
      : fieldErrorKey(fault.kind);
  }

  private reconcileDeletion(quiz: Quiz): void {
    const deletion = this.deletion();
    if (!deletion) {
      return;
    }
    const question = quiz.questions.find((other) => other.id === deletion.question.id);
    if (question) {
      this.deletion.set({ question, version: quiz.version });
    } else {
      this.deletion.set(null);
      this.notice.set({
        key: isPage(deletion.question) ? 'editor.pageDeleted' : 'editor.deleted',
      });
    }
  }

  private close(): void {
    this.deletion.set(null);
    this.changing.set(null);
    this.clearMessages();
  }

  private clearMessages(): void {
    this.problem.set(null);
    this.notice.set(null);
    this.inBar.set(null);
  }

  private write(
    request: Observable<Quiz>,
    done: (quiz: Quiz) => void,
    explained?: (problem: Problem) => boolean,
  ): void {
    if (this.pending()) {
      return;
    }
    this.writing.set(true);
    this.request('quiz.saving', request, done, explained);
  }

  private request(
    waiting: string,
    request: Observable<Quiz>,
    done: (quiz: Quiz) => void,
    explained?: (problem: Problem) => boolean,
  ): void {
    this.pending.set(waiting);
    this.problem.set(null);
    this.notice.set(null);
    const finish = () => {
      this.pending.set(null);
      this.writing.set(false);
    };
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (quiz) => {
        finish();
        // Every answer here is the whole quiz as it is now.
        this.stale.set(false);
        this.inBar.set(null);
        done(quiz);
      },
      error: (error: unknown) => {
        const writing = this.writing();
        finish();
        const problem = toProblem(error);
        if (
          (writing && problem.outcomeUnknown) ||
          problem.code === 'quiz_changed' ||
          problem.code === 'question_not_found'
        ) {
          this.stale.set(true);
        }
        if (problem.code === 'quiz_not_found') {
          this.gone.set(true);
          this.deletion.set(null);
          this.interrupted.set(this.changing());
          this.changing.set(null);
          this.inBar.set(null);
        }
        // A quiz that is gone has a message of its own, `quiz-gone`.
        if (!explained?.(problem) && problem.code !== 'quiz_not_found') {
          this.problem.set(problem);
        }
      },
    });
  }

  /** For a change made from a question's buttons, which go away with the quiz. */
  private focusIfGone(id: string): (problem: Problem) => boolean {
    return (problem) => {
      if (problem.code === 'quiz_not_found' && !this.elsewhere(id)) {
        this.focusElement('quiz-gone');
      }
      return false;
    };
  }

  /** The bar has little room: a shorter text where the whole one would fill it. */
  protected barKey(problem: Problem): string {
    if (problem.code === 'login_required') {
      return 'editor.barLoginEnded';
    }
    if (asksForReload(problem)) {
      return 'errors.reload';
    }
    if (!this.unsure()) {
      return problem.key;
    }
    return problem.key === 'errors.noAnswer' ? 'editor.barNoAnswer' : 'editor.barFailed';
  }

  /** For a move or a deletion: what went wrong is said where the host is, in the bottom bar. */
  private failedAt(id: string): (problem: Problem) => boolean {
    const gone = this.focusIfGone(id);
    return (problem) => {
      if (problem.code !== 'quiz_not_found') {
        this.inBar.set(id);
        this.unsure.set(problem.outcomeUnknown);
      }
      return gone(problem);
    };
  }

  /** Whether the focus has left the question's list item. */
  private elsewhere(id: string): boolean {
    return focusIsElsewhere(
      this.host.nativeElement.querySelector(`[data-question="${CSS.escape(id)}"]`),
    );
  }

  private focusNow(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }

  /** The heading of a question, or of the quiz when there is none. */
  private focusQuestion(id: string | undefined): void {
    this.afterRender(() => this.focusNow(id ? `[data-question="${CSS.escape(id)}"] h2` : 'h1'));
  }

  /** The list item moved in the page, which drops the focus and may leave it out of sight. */
  private showMoved(id: string, button: string, reveal: boolean): void {
    this.afterRender(() => {
      const item = this.host.nativeElement.querySelector(`[data-question="${CSS.escape(id)}"]`);
      const pressed = item?.querySelector<HTMLElement>(`#${CSS.escape(button)}`);
      pressed?.focus({ preventScroll: true });
      // Whoever has scrolled away while waiting stays there.
      if (reveal) {
        // The whole question where it fits, and in any case the button that was pressed.
        item?.scrollIntoView?.({ block: 'nearest' });
        pressed?.scrollIntoView?.({ block: 'nearest' });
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
