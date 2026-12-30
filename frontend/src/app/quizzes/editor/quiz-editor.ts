import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormRoot, form } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AccountGuard } from '../../account/account-guard';
import { LoginLink } from '../../account/login-link';
import { LoginPrompt } from '../../account/login-prompt';
import { LoadError } from '../../api/load-error';
import { FieldError, Problem, asksForReload, fieldErrorKey, toProblem } from '../../api/problem';
import { focusIsElsewhere } from '../../focus';
import { GameStarter } from '../../game/game-starter';
import { Timing } from '../../game/game-state';
import { Dialog } from '../../ui/dialog';
import { Icon } from '../../ui/icon';
import { watchSight } from '../../ui/scroll';
import { Shell } from '../../ui/shell';
import { randomUuid } from '../../uuid';
import { canEdit, canEditQuestion, plainText } from '../blocks/registry';
import { Uploads } from '../media/upload';
import { NewQuestion } from '../new-question';
import { Playback, Question, QuestionType, Quiz, QuizApi } from '../quiz-api';
import { RETIRED_TYPES } from '../retired-types';
import { RejectedTitle, TitleForm, titleFault } from '../title-form';
import { QuestionDraft, canonical } from './question-draft';
import { QuestionForm } from './question-form';
import { PlaybackChoice } from './playback-choice';
import { VideoSizeNote, videosOf } from './video-size-note';
import { QuestionSummary } from './question-summary';
import { TimingChoice, defaultPoints } from './timing-choice';
import { MadeType, TypeForm } from '../types/type-form';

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
 * The questions of one quiz. `quiz` is what the server last sent; `draft` is what the host is
 * writing. Only one request that changes or reads the quiz is under way at a time.
 */
@Component({
  selector: 'app-quiz-editor',
  imports: [
    AccountGuard,
    Dialog,
    FormRoot,
    Icon,
    LoadError,
    LoginLink,
    LoginPrompt,
    NgTemplateOutlet,
    PlaybackChoice,
    VideoSizeNote,
    QuestionForm,
    QuestionSummary,
    RouterLink,
    Shell,
    TimingChoice,
    TitleForm,
    TranslatePipe,
    TypeForm,
  ],
  templateUrl: './quiz-editor.html',
  providers: [Uploads],
  styleUrl: './quiz-editor.css',
  host: { '(window:online)': 'recover()' },
})
export class QuizEditor {
  readonly quizId = input.required<string>();

  private readonly api = inject(QuizApi);
  protected readonly videosOf = videosOf;
  private readonly starter = inject(GameStarter);
  private readonly uploads = inject(Uploads);
  private readonly router = inject(Router);
  private readonly newQuestion = inject(NewQuestion);
  /** Why no game could be started. */
  protected readonly startProblem = signal<Problem | null>(null);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly generation = signal(0);
  protected readonly quiz = this.api.quiz(() => {
    this.generation();
    return this.quizId();
  });
  protected readonly types = this.api.questionTypes();

  /** The quiz was refused: nobody is logged in. */
  protected readonly needsLogin = computed(() => {
    const error = this.quiz.error();
    return !!error && toProblem(error).code === 'login_required';
  });

  protected readonly draft = signal<QuestionDraft | null>(null);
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
  /** Faults the server reported that no field stands for. */
  protected readonly otherFaults = signal<FieldError[]>([]);
  protected readonly notice = signal<Notice | null>(null);
  /** The other window's question, when the open one was changed there too. */
  protected readonly theirs = signal<Question | null>(null);
  private readonly uploadEnded = effect(() => {
    // The wait that was asked for is over.
    if (!this.uploads.busy() && untracked(this.notice)?.key === 'editor.media.wait') {
      this.notice.set(null);
    }
  });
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
    const count = quiz.questions.filter((question) => question.maxPoints === from).length;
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
  /** What the open question can be; the studio replaces some types, except where they are. */
  protected readonly selectable = computed(() => {
    const own = this.draft()?.target;
    const current = own ? this.draft()!.definition.id : null;
    return this.choices().filter((type) => !RETIRED_TYPES.has(type.id) || type.id === current);
  });
  /** The types offered for a new question of the old kind. */
  private readonly offered = computed(() =>
    this.choices().filter((type) => !type.hidden && !RETIRED_TYPES.has(type.id)),
  );
  /** The studio's page asked for a question of the old kind. */
  private readonly askedFor = effect(() => {
    const id = this.newQuestion.type();
    if (id !== null && this.quiz.hasValue() && this.types.hasValue()) {
      untracked(() => {
        this.newQuestion.type.set(null);
        this.addOld(id);
      });
    }
  });
  /** The form for a new question type is open over the question. */
  protected readonly making = signal(false);
  protected readonly full = computed(
    () => this.quiz.hasValue() && this.quiz.value().questions.length >= MAX_QUESTIONS,
  );

  /** The types there are editors for. */
  protected readonly choices = computed(() =>
    (this.types.hasValue() ? this.types.value() : []).filter(canEdit),
  );

  /** Why no question can be added now: the id of the text that says so. */
  protected addReason(): string | null {
    if (this.draft() || this.changing()) {
      return 'one-at-a-time';
    }
    if (this.stale()) {
      return 'load-first';
    }
    return this.types.error() || this.types.isLoading() || this.full() ? 'cannot-add' : null;
  }

  protected addBlocked(): boolean {
    return this.pending() !== null || this.addReason() !== null;
  }

  protected numberOf(id: string | null): number {
    return this.quiz.hasValue()
      ? this.quiz.value().questions.findIndex((question) => question.id === id) + 1
      : 0;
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
    return this.writing() || changed || this.draftChanged();
  }

  /** Also a file on its way, which closing the question would stop. */
  private draftChanged(): boolean {
    const draft = this.draft();
    return !!draft && (draft.dirty() || this.uploads.busy());
  }

  confirmLeave(): boolean {
    return !this.unsaved() || window.confirm(this.translate.instant('editor.leave'));
  }

  /** Undefined while the types are not fetched, null for one the server does not list. */
  protected definitionOf({ typeId, design }: Question): QuestionType | null | undefined {
    if (design) {
      return undefined;
    }
    return this.types.hasValue()
      ? (this.types.value().find((type) => type.id === typeId) ?? null)
      : undefined;
  }

  protected editable(question: Question): boolean {
    if (question.design) {
      return true;
    }
    const definition = this.definitionOf(question);
    return !!definition && canEditQuestion(definition, question);
  }

  /** Deleting it may then delete the file too. Known also while the types are not. */
  protected hasFile({ content, design }: Question): boolean {
    if (design) {
      return design.rows.flat().some((area) => area.blocks.some((block) => !!block.file));
    }
    return content.some((value) => !!(value as { file?: unknown } | null)?.file);
  }

  /** Whether the host can see enough of the question to decide about deleting it. */
  protected seen({ content, design }: Question): boolean {
    return !!design || this.types.hasValue() || content.some((value) => plainText(value) !== null);
  }

  /** Why no game can be started now: the id of the text that says so. */
  protected startReason(): string | null {
    if (this.draft() || this.changing() || this.deletion()) {
      return 'one-at-a-time';
    }
    return this.quiz.value()?.questions.length ? null : 'no-questions';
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
    const busy = this.draft() || this.deletion() || this.changing();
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
    const draft = this.draft();
    const texts: Record<string, Notice> = {
      'load-first': { key: 'editor.loadFirst' },
      'cannot-add': this.full()
        ? { key: 'editor.full', params: { max: MAX_QUESTIONS } }
        : {
            key: this.types.isLoading() ? 'editor.loadingTypes' : 'editor.noTypesYet',
          },
      'one-at-a-time': draft
        ? {
            key: draft.target === null ? 'editor.oneAtATimeNew' : 'editor.oneAtATime',
            params: { number: this.numberOf(draft.target) },
          }
        : this.changing()
          ? { key: this.changingFirst() }
          : {
              key: 'editor.answerFirst',
              params: { number: this.numberOf(this.deletion()?.question.id ?? null) },
            },
      'no-questions': { key: 'editor.startNeedsQuestion' },
      first: { key: 'editor.isFirst' },
      last: { key: 'editor.isLast' },
    };
    this.notice.set({ ...texts[reason], warning: true });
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

  private addOld(typeId: string): void {
    const type = this.offered().find(({ id }) => id === typeId) ?? this.offered()[0];
    if (type && !this.addBlocked() && this.quiz.hasValue()) {
      this.open(QuestionDraft.blank(type, this.origin(null, null), this.handlers, this.injector));
    }
  }

  protected edit(question: Question): void {
    if (this.draft() || this.changing() || this.stale()) {
      this.explain(this.draft() || this.changing() ? 'one-at-a-time' : 'load-first');
      return;
    }
    if (!this.editable(question) || this.pending()) {
      return;
    }
    if (question.design) {
      void this.router.navigate(['/quizzes', this.quizId(), 'studio', question.id]);
      return;
    }
    this.open(this.draftOf(question, canonical(this.definitionOf(question)!, question)));
  }

  private draftOf(question: Question, base: string): QuestionDraft {
    return QuestionDraft.of(
      this.definitionOf(question)!,
      question,
      this.origin(question.id, base),
      this.handlers,
      this.injector,
    );
  }

  protected changeType(type: QuestionType): void {
    const draft = this.draft();
    // Also while saving: the select has already changed, and the save keeps what differs.
    if (draft) {
      this.otherFaults.set([]);
      this.draft.set(draft.withType(type));
    }
  }

  /** The type just made, or the equal one that was there, is chosen for the open question. */
  protected typeMade({ type, existed }: MadeType): void {
    this.making.set(false);
    this.types.update((types) => [...(types ?? []).filter(({ id }) => id !== type.id), type]);
    this.changeType(type);
    const key = 'questionType.' + type.id + '.name';
    const translated = this.translate.instant(key);
    const name = translated === key ? type.name : translated;
    this.notice.set({
      key: existed ? 'types.existedChosen' : 'types.madeChosen',
      params: { name },
      warning: existed,
    });
    // The dialog gave the focus back to its button: on to what has changed.
    this.afterRender(() => this.focusNow('#question-type'));
  }

  protected cancel(): void {
    const draft = this.draft();
    if (!draft || this.pending()) {
      return;
    }
    if (this.draftChanged() && !window.confirm(this.translate.instant('editor.discard'))) {
      return;
    }
    const target = draft.target;
    this.close();
    // In a quiz that is gone there is nothing to go back to but the message saying so.
    if (this.gone()) {
      this.focusElement('quiz-gone');
    } else if (target) {
      this.focusElement(`edit-${target}`);
    } else {
      this.focusAdd();
    }
  }

  protected askDelete(question: Question): void {
    if (this.draft() || this.changing()) {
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
        const place = this.numberOf(question.id) - 1;
        this.quiz.set(quiz);
        this.close();
        this.notice.set({ key: 'editor.deleted' });
        // On to the question that took its place, so that the host stays where they were.
        if (move) {
          this.focusQuestion(quiz.questions[Math.min(place, quiz.questions.length - 1)]?.id);
        }
      },
      this.failedAt(question.id),
    );
  }

  protected move(question: Question, by: -1 | 1): void {
    if (this.draft() || this.deletion() || this.changing()) {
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
      this.explain(by < 0 ? 'first' : 'last');
      return;
    }
    [ids[from], ids[to]] = [ids[to], ids[from]];
    const button = `${by < 0 ? 'up' : 'down'}-${question.id}`;
    const seen = watchSight(this.host.nativeElement.querySelector(`#${CSS.escape(button)}`));
    this.write(
      this.api.orderQuestions(this.quizId(), version, ids),
      (quiz) => {
        const move = !this.elsewhere(question.id);
        const reveal = seen();
        this.quiz.set(quiz);
        this.notice.set({ key: 'editor.moved', params: { number: to + 1 } });
        // The list item moved in the page, which drops the focus.
        if (move) {
          this.showMoved(question.id, button, reveal);
        }
      },
      this.failedAt(question.id),
    );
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
    const draft = this.draft()?.target;
    const deletion = this.deletion()?.question.id;
    if (this.draft()) {
      this.focusNow('#draft-heading');
    } else if (deletion) {
      this.focusNow(`#keep-${CSS.escape(deletion)}`);
    } else if (this.changing()?.what === 'title') {
      this.titleForm()?.focus();
    } else if (this.changing()) {
      this.focusNow('.changing input:checked');
    } else if (!failed) {
      this.focusNow('h1');
    }
    this.request('quiz.loadingLatest', this.api.latest(this.quizId()), (quiz) => {
      const wasDraft = this.draft() !== null;
      const stayed = !focusIsElsewhere(this.host.nativeElement);
      this.quiz.set(quiz);
      this.clearMessages();
      this.notice.set({ key: 'editor.latestLoaded' });
      this.reconcileDeletion(quiz);
      this.reconcileDraft(quiz);
      this.reconcileChange(quiz);
      // Pressed in the bottom bar: back to the question it was about.
      if (failed && stayed && !draft && !deletion) {
        this.focusQuestion(failed);
      }
      // What had the focus may be closed by what was loaded.
      if (wasDraft && !this.draft() && !focusIsElsewhere(this.host.nativeElement)) {
        this.focusQuestion(draft ?? quiz.questions.at(-1)?.id);
      } else if (deletion && !this.deletion() && !focusIsElsewhere(this.host.nativeElement)) {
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
    if (this.types.error()) {
      this.types.reload();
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

  private readonly handlers = {
    submit: () => this.save(),
    quizTiming: () => this.quizTiming(),
    invalid: () =>
      this.afterRender(() => {
        // Perhaps nothing is wrong but that the file is still on its way.
        if (this.waitingForUpload()) {
          return;
        }
        const draft = this.host.nativeElement.querySelector('.draft');
        const control = draft?.querySelector<HTMLElement>('[aria-invalid="true"]');
        control?.focus();
        // What is wrong, and not only where, is brought into sight.
        const described =
          control?.getAttribute('aria-describedby') ??
          control?.closest('fieldset')?.getAttribute('aria-describedby');
        const message = described && draft?.querySelector(`#${described.split(' ')[0]}`);
        if (message) {
          message.scrollIntoView?.({ block: 'nearest' });
        }
      }),
  };

  /** Says so, if the open question has a file that is still on its way. */
  private waitingForUpload(): boolean {
    const waiting = !!this.draft()?.definition.content.some(
      ({ block }, i) => block === 'media' && this.uploads.of(i).busy(),
    );
    if (waiting) {
      this.notice.set({ key: 'editor.media.wait', warning: true });
    }
    return waiting;
  }

  private save(): void {
    const draft = this.draft();
    if (!draft || this.pending()) {
      return;
    }
    // Saved now, the question would go without the file that is on its way.
    if (this.waitingForUpload()) {
      return;
    }
    const body = draft.body();
    const sent = JSON.stringify(body);
    const refusable = draft.sent();
    // A click leaves the focus in the field that had it, which may be far from the button.
    const button = this.host.nativeElement.querySelector('.draft button[type="submit"]');
    const focused = document.activeElement?.closest('.draft') ? document.activeElement : null;
    const watched = [watchSight(button), watchSight(focused)];
    const { target, version, newId } = draft;
    const request = target
      ? this.api.replaceQuestion(this.quizId(), version, target, body)
      : this.api.addQuestion(this.quizId(), version, { id: newId, ...body });
    this.write(
      request,
      (quiz) => {
        const id = target ?? newId;
        const move = !focusIsElsewhere(this.host.nativeElement.querySelector('.draft'));
        this.quiz.set(quiz);
        // The host may have gone on typing, or changed the type, while the save was under way.
        const now = this.draft()!;
        if (JSON.stringify(now.body()) !== sent) {
          now.target = id;
          now.version = quiz.version;
          now.base = sent;
          now.unconfirmed.clear();
          this.theirs.set(null);
          this.notice.set({ key: 'editor.savedButNewer' });
          // A new question's form moves into the list, which drops the focus.
          if (!target && move) {
            this.focusForm();
          }
          return;
        }
        this.close();
        this.notice.set({ key: 'editor.saved' });
        if (move) {
          this.focusElement(`edit-${id}`);
        }
      },
      (problem) => {
        const now = this.draft()!;
        if (problem.outcomeUnknown) {
          now.unconfirmed.add(sent);
        }
        if (problem.code !== 'validation_failed') {
          this.showTrouble(
            button,
            watched.some((seen) => seen()),
          );
          return false;
        }
        const others = now.reject(problem.fields, refusable);
        this.otherFaults.set(others);
        now.submitted.set(true);
        if (others.length < problem.fields.length) {
          // What was refused may have been corrected while the answer was on its way.
          if (!others.length && now.valid()) {
            this.notice.set({ key: 'editor.refusedEarlier' });
            return true;
          }
          if (!focusIsElsewhere(this.host.nativeElement.querySelector('.draft'))) {
            this.handlers.invalid();
          }
          // Explained next to the fields.
          return !others.length;
        }
        return false;
      },
    );
  }

  /** After loading the latest: what that means for the question being written. */
  private reconcileDraft(quiz: Quiz): void {
    const draft = this.draft();
    if (!draft) {
      return;
    }
    const written = JSON.stringify(draft.body());
    const stored = (question: Question) =>
      !question.design && this.editable(question)
        ? canonical(this.definitionOf(question)!, question)
        : null;
    // A new question was saved if and only if its id is in the quiz.
    const id = draft.target ?? draft.newId;
    const current = quiz.questions.find((question) => question.id === id);
    draft.version = quiz.version;

    if (!current) {
      if (draft.target) {
        // Deleted elsewhere. What was typed can still be saved, as a new question.
        draft.target = null;
        draft.base = null;
        this.notice.set({ key: 'editor.deletedElsewhere' });
      } else {
        this.notice.set({ key: 'editor.stillUnsaved' });
      }
      return;
    }
    // From here on it is stored, and saving it changes it.
    draft.target = current.id;
    const now = stored(current);
    if (now === written) {
      this.close();
      this.notice.set({ key: 'editor.alreadySaved' });
    } else if (now !== null && now === draft.base) {
      this.notice.set({ key: 'editor.stillUnsaved' });
    } else if (now !== null && draft.unconfirmed.has(now)) {
      // The host's own earlier save, not another window's change.
      draft.base = now;
      this.notice.set({ key: 'editor.savedButNewer' });
    } else if (now === null && draft.dirty()) {
      // What is there now cannot be edited here, so it is never replaced.
      draft.target = null;
      draft.base = null;
      draft.newId = randomUuid();
      draft.unconfirmed.clear();
      this.notice.set({ key: 'editor.changedToUneditable' });
    } else if (now === null) {
      // Nothing of the host's to lose.
      this.close();
      this.notice.set({ key: 'editor.changedElsewhere' });
    } else if (draft.dirty()) {
      draft.base = now;
      this.theirs.set(current);
    } else {
      // Nothing of the host's to lose: show the other window's question. Focus stays.
      this.draft.set(this.draftOf(current, now));
      this.notice.set({ key: 'editor.changedElsewhere' });
    }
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
      this.notice.set({ key: 'editor.deleted' });
    }
  }

  private origin(target: string | null, base: string | null) {
    return { target, base, version: this.quiz.value()!.version, newId: randomUuid() };
  }

  private open(draft: QuestionDraft): void {
    this.clearMessages();
    this.deletion.set(null);
    this.draft.set(draft);
    this.focusForm();
  }

  private focusForm(): void {
    this.afterRender(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>('.draft form :is(input, textarea, select)')
        ?.focus(),
    );
  }

  private close(): void {
    this.uploads.reset();
    this.making.set(false);
    this.draft.set(null);
    this.deletion.set(null);
    this.changing.set(null);
    this.clearMessages();
  }

  private clearMessages(): void {
    this.problem.set(null);
    this.otherFaults.set([]);
    this.theirs.set(null);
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
    this.otherFaults.set([]);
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

  /** The message of a failed save pushes the buttons down: both are kept in sight. */
  private showTrouble(button: Element | null, seen: boolean): void {
    if (!seen) {
      return;
    }
    this.afterRender(() => {
      this.host.nativeElement
        .querySelector('.draft .banner.error')
        ?.scrollIntoView?.({ block: 'nearest' });
      button?.scrollIntoView?.({ block: 'nearest' });
    });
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

  /** Whichever "Add question" the screen shows; a hidden one cannot take the focus. */
  private focusAdd(): void {
    this.afterRender(() =>
      this.host.nativeElement
        .querySelectorAll<HTMLElement>('[data-add]')
        .forEach((button) => button.focus()),
    );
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
