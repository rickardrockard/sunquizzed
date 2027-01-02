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
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { AccountGuard } from '../account/account-guard';
import { Accounts } from '../account/accounts';
import { LoginPrompt } from '../account/login-prompt';
import { LoadError } from '../api/load-error';
import { Problem, toProblem } from '../api/problem';
import { ClueStatus } from '../game/clue-status';
import type { DesignButton } from '../game/design/button';
import type { DesignAnswer, TypedRight } from '../game/design/design';
import { DesignSlot } from '../game/design/design-slot';
import { judgedByPart, partsOf } from '../game/design/parts';
import { useDesignTexts } from '../game/design/texts';
import { Points } from '../game/format';
import { InfoPage } from '../game/info-page';
import { GLANCE } from '../game/settle';
import { Steps } from '../game/steps';
import { useMapTexts } from '../map/texts';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { Check, PracticeApi, PracticeQuestion, PracticeQuiz, Which } from './practice-api';
import {
  Entry,
  Progress,
  answeredIn,
  begin,
  beginWrong,
  givenOf,
  pageAt,
  read,
  readInstant,
  renamed,
  storageKey,
  tallyOf,
  toldWith,
  untold,
  wrongIn,
  write,
  writeInstant,
} from './progress';
import { usePracticeTexts } from './texts';
import { Help } from '../help/help';
import { Worth } from '../game/design/worth';

/**
 * `/quizzes/:quizId/practice` and `/practice/:readyId`: one user plays a quiz alone, without a
 * clock, see docs/contracts/alone.md. The server judges each answer and keeps nothing until the
 * best result at the end; where one is, is kept in this browser.
 */
@Component({
  selector: 'app-practice-page',
  imports: [
    Worth,
    Help,
    AccountGuard,
    ClueStatus,
    DesignSlot,
    Icon,
    InfoPage,
    LanguageChoice,
    LoadError,
    LoginPrompt,
    Points,
    RouterLink,
    Steps,
    TranslatePipe,
  ],
  templateUrl: './practice-page.html',
  styleUrl: './practice-page.css',
  host: {
    '(window:online)': 'recover()',
    '(document:keydown)': 'keyDown($event)',
  },
})
export class PracticePage {
  /** From the address: an own quiz, or a ready-made one, with `smallIslands=false` to leave them. */
  readonly quizId = input<string>();
  readonly readyId = input<string>();
  readonly smallIslands = input<string>();

  private readonly api = inject(PracticeApi);
  protected readonly accounts = inject(Accounts);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly language = inject(TranslateService).currentLang;
  private readonly scroll = viewChild<ElementRef<HTMLElement>>('scroll');

  protected readonly guest = computed(() => {
    const { kind } = this.accounts.state();
    return this.user() === null && (kind === 'guest' || kind === 'lapsed');
  });
  protected readonly unknownUser = computed(() => {
    const state = this.accounts.state();
    return this.user() === null && state.kind === 'failed' ? state.error : null;
  });
  /** Whose practice this page shows: the first user that it was opened by. */
  private readonly user = signal<string | null>(null);

  protected readonly quiz = signal<PracticeQuiz | null>(null);
  protected readonly loadError = signal<unknown>(null);
  protected readonly progress = signal<Progress | null>(null);
  /** The quiz is not the one that was practised, which begins again. */
  protected readonly changed = signal(false);
  /** What is being waited for. */
  protected readonly busy = signal<'check' | 'clue' | null>(null);
  /** The result is on its way, which nothing on a page after the last question waits for. */
  protected readonly saving = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  /** The current question at a later clue. */
  private readonly clued = signal<{
    number: number;
    step: number;
    question: PracticeQuestion;
  } | null>(null);
  /** How the current question went. */
  private readonly answered = signal<{ number: number; check: Check } | null>(null);
  /** What the button that sends says, as the design has it. */
  protected readonly submit = signal<DesignButton | null>(null);

  /** Right or wrong at once, as chosen in this browser. */
  protected readonly instant = signal(readInstant());
  /** Typed texts, of parts, that whoever practises is asked to rule on. */
  private readonly partUnruled = signal<string[]>([]);
  /** The latest verdict on parts, for a screen reader. */
  protected readonly told = signal<{ right: number; wrong: number } | null>(null);

  private request: Subscription | null = null;
  /** For parts, which are asked about while the question goes on. */
  private partRequest: Subscription | null = null;
  /** Of the result: it goes on while pages are passed. */
  private keeping: Subscription | null = null;
  private key = '';
  /**
   * When what is on the screen took the place of something else: a press just after was not meant
   * for it. A page that was just loaded replaces nothing.
   */
  private shownAt = -Infinity;

  /** The page that is shown in place of a question. */
  protected readonly page = computed(() => {
    const progress = this.progress();
    return progress ? pageAt(this.quiz()!, progress) : null;
  });
  protected readonly number = computed(() => {
    const progress = this.progress();
    return progress && !this.page() ? (progress.round[progress.at] ?? null) : null;
  });
  protected readonly ended = computed(
    () => !!this.progress() && !this.page() && this.number() === null,
  );
  protected readonly entry = computed(() => {
    const number = this.number();
    return number === null ? null : this.progress()!.entries[number - 1];
  });
  protected readonly check = computed(() => {
    const answered = this.answered();
    return answered && answered.number === this.number() ? answered.check : null;
  });
  /** Missing while a later clue is being fetched again. */
  protected readonly question = computed(() => {
    const number = this.number();
    const entry = this.entry();
    if (number === null || !entry) {
      return null;
    }
    const first = this.quiz()!.questions[number - 1];
    if (entry.step === 1 || entry.sent) {
      return first;
    }
    const clued = this.clued();
    return clued && clued.number === number && clued.step === entry.step ? clued.question : null;
  });
  /** What is filled in, and fixed, by the names of the marks in the design that is shown. */
  protected readonly filled = computed(() => this.shown(this.entry()?.answer ?? null));
  protected readonly fixed = computed(() => this.shown(this.entry()?.fixed ?? {}));

  private shown<T extends object | null>(values: T): T {
    const closed = this.check()?.design;
    const open = this.question()?.design;
    return values && closed && open ? renamed(values, open, closed) : values;
  }
  /** Whether the question can be told right or wrong part by part: then there is a switch. */
  protected readonly offered = computed(() => {
    const design = this.check()?.design ?? this.question()?.design;
    return !!design && partsOf(design, null).count > 1 && judgedByPart(design).length > 0;
  });
  protected readonly judging = computed(() => this.instant() && this.offered());
  /** What was answered and told, which stays also with the switch turned off. */
  protected readonly answeredParts = computed(() => this.entry()?.answered ?? {});
  protected readonly judgedParts = computed(() =>
    this.check() ? undefined : this.entry()?.judged,
  );

  /** The points of a right answer at the clue that is shown. */
  protected readonly maxPoints = computed(() => {
    const result = this.check()?.result;
    // Answered, the question is that of the first clue again.
    return result?.maxPoints ?? this.entry()?.points ?? this.question()?.maxPoints ?? 0;
  });
  /** A typed text that is not listed, which whoever practises rules on. */
  protected readonly unruled = computed(() => {
    const check = this.check();
    const entry = this.entry();
    const asked = check ? check.unruled : entry?.sent ? [] : this.partUnruled();
    const ask = asked?.find((id) => entry?.rulings?.[id] === undefined);
    const solution = check ? check.solution : entry?.judged?.solution;
    if (!ask) {
      return null;
    }
    return {
      ask,
      text: String(entry!.answer?.[ask] ?? ''),
      right: (solution?.[ask] as TypedRight | undefined)?.texts?.join(', ') ?? '',
    };
  });
  protected readonly judged = computed(() => {
    const result = this.check()?.result;
    if (!result) {
      return null;
    }
    const several = partsOf(this.check()!.design, null).count > 1;
    const { share, right, wrong, missed, points } = result;
    return {
      verdict: share >= 1 ? 'right' : share > 0 ? 'partly' : 'wrong',
      several: several ? { right, wrong, missed } : null,
      points: this.progress()!.all ? points : null,
    };
  });
  /** Over all questions, as each was last answered. */
  protected readonly tally = computed(() => {
    const quiz = this.quiz();
    const progress = this.progress();
    if (!quiz || !progress) {
      return { right: 0, parts: 0 };
    }
    return quiz.questions.reduce(
      (sum, { design }, index) => {
        const { right, parts } = tallyOf(design, progress.entries[index]);
        return { right: sum.right + right, parts: sum.parts + parts };
      },
      { right: 0, parts: 0 },
    );
  });
  protected readonly anyWrong = computed(
    () => this.ended() && wrongIn(this.quiz()!, this.progress()!).length > 0,
  );
  /** What the button that goes on says: what comes. */
  protected readonly onward = computed(() => {
    const progress = this.progress()!;
    const page = this.page();
    const after = page ? { passed: page.index + 1 } : { at: progress.at + 1 };
    const next = { ...progress, ...after };
    if (pageAt(this.quiz()!, next)) {
      return 'practice.goOn';
    }
    if (next.at === progress.round.length) {
      return 'practice.result';
    }
    return page ? 'practice.goOn' : 'practice.next';
  });

  constructor() {
    usePracticeTexts();
    useDesignTexts();
    useMapTexts();
    this.accounts.refresh();
    effect(() => {
      const state = this.accounts.state();
      if (state.kind === 'user') {
        untracked(() => this.user.update((user) => user ?? state.username));
      }
    });
    // The texts of a ready-made quiz are in the language of the app.
    const language = computed(() => (this.readyId() ? this.language() : null));
    effect(() => {
      language();
      this.quizId();
      this.readyId();
      this.smallIslands();
      if (this.user() !== null) {
        untracked(() => this.load());
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.request?.unsubscribe();
      this.partRequest?.unsubscribe();
      this.keeping?.unsubscribe();
    });
  }

  private which(): Which {
    const readyId = this.readyId();
    return readyId
      ? {
          readyId,
          language: this.language() === 'sv' ? 'sv' : 'en',
          smallIslands: this.smallIslands() !== 'false',
        }
      : { quizId: this.quizId()! };
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.leaveParts();
    this.keeping?.unsubscribe();
    this.saving.set(false);
    this.busy.set(null);
    this.loadError.set(null);
    this.problem.set(null);
    const which = this.which();
    this.key = storageKey(this.user()!, which);
    this.request = this.api.quiz(which).subscribe({
      next: (quiz) => {
        const saved = read(this.key);
        const same = saved?.version === quiz.version;
        if (saved && !same) {
          this.changed.set(true);
        }
        this.quiz.set(quiz);
        this.set(same ? saved : begin(quiz));
        this.enter();
      },
      error: (error: unknown) => this.loadError.set(error),
    });
  }

  private set(progress: Progress): void {
    this.progress.set(progress);
    write(this.key, progress);
  }

  private change(change: Partial<Entry>): void {
    const number = this.number()!;
    const progress = this.progress()!;
    this.set({
      ...progress,
      entries: progress.entries.map((entry, index) =>
        index === number - 1 ? { ...entry, ...change } : entry,
      ),
    });
  }

  /** Fetches what the server is needed for where one is: also after a reload. */
  protected enter(): void {
    this.request?.unsubscribe();
    this.busy.set(null);
    this.problem.set(null);
    // Once the last question is passed, also with pages left.
    const { all, at, round, saved } = this.progress()!;
    if (all && at === round.length && !saved) {
      this.keep();
    }
    const entry = this.entry();
    if (!entry) {
      return;
    }
    if (entry.sent) {
      if (!this.check()) {
        this.judge();
      }
    } else {
      if (entry.step > 1 && !this.question()) {
        this.fetchStep(entry.step);
      }
      this.tellParts();
    }
  }

  private failed(error: unknown): void {
    this.busy.set(null);
    const problem = toProblem(error);
    if (problem.code === 'quiz_changed') {
      this.changed.set(true);
      write(this.key, { ...this.progress()!, version: -1 });
      this.quiz.set(null);
      this.progress.set(null);
      this.shownAt = performance.now();
      this.load();
      return;
    }
    if (problem.code === 'login_required') {
      this.accounts.refresh();
    }
    this.problem.set(problem);
  }

  private fetchStep(step: number): void {
    const number = this.number()!;
    this.busy.set('clue');
    this.problem.set(null);
    this.request = this.api.question(this.which(), this.quiz()!.version, number, step).subscribe({
      next: (question) => {
        this.busy.set(null);
        this.shownAt = performance.now();
        this.clued.set({ number, step, question });
        this.change({ step, points: question.maxPoints });
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  protected nextClue(): void {
    const entry = this.entry()!;
    const more = entry.step < this.question()!.stepCount!;
    if (more && !entry.sent && !this.busy() && !this.tooSoon()) {
      this.fetchStep(entry.step + 1);
    }
  }

  protected pick(answer: DesignAnswer): void {
    if (this.busy() || this.entry()?.sent) {
      return;
    }
    this.change({ answer });
    this.answerParts();
  }

  protected setInstant(instant: boolean): void {
    this.instant.set(instant);
    writeInstant(instant);
  }

  /** What is filled in among the parts that are told at once can no longer be changed. */
  protected answerParts(written?: string): void {
    if (!this.judging() || !this.question() || this.entry()?.sent) {
      return;
    }
    this.change({ answered: answeredIn(this.question()!.design, this.entry()!, written) });
    this.tellParts();
  }

  /**
   * Asks how the answered parts went that nothing is told of. One request at a time: what is
   * answered meanwhile goes in the next, and nothing waits for any of it.
   */
  private tellParts(): void {
    const entry = this.entry();
    if (this.partRequest || !entry || entry.sent) {
      return;
    }
    const answer = untold(entry);
    const asks = Object.keys(answer);
    // What waits for a ruling is not asked about again until it has one.
    if (
      asks.every((ask) => this.partUnruled().includes(ask) && entry.rulings?.[ask] === undefined)
    ) {
      return;
    }
    const number = this.number()!;
    const rulings = Object.fromEntries(
      Object.entries(entry.rulings ?? {}).filter(([ask]) => asks.includes(ask)),
    );
    const given = givenOf({ step: entry.step, answer, rulings });
    this.problem.set(null);
    this.partRequest = this.api
      .checkParts(this.which(), this.quiz()!.version, number, given)
      .subscribe({
        next: (parts) => {
          this.partRequest = null;
          const unruled = parts.unruled ?? [];
          if (unruled.length && !this.unruled()) {
            // The buttons under the question change.
            this.shownAt = performance.now();
          }
          this.partUnruled.set(unruled);
          const shares = Object.values(parts.shares).flatMap((share) =>
            typeof share === 'number' ? [share] : Object.values(share),
          );
          const right = shares.filter((share) => share > 0).length;
          this.told.set({ right, wrong: shares.length - right });
          this.change({ judged: toldWith(this.entry()!.judged, parts) });
          this.tellParts();
        },
        error: (error: unknown) => {
          this.partRequest = null;
          this.failed(error);
        },
      });
  }

  private leaveParts(): void {
    this.partRequest?.unsubscribe();
    this.partRequest = null;
    this.partUnruled.set([]);
    this.told.set(null);
  }

  protected send(): void {
    const button = this.submit();
    if (!button?.ready || this.busy() || this.tooSoon() || button.press() === false) {
      return;
    }
    this.judge();
    this.leaveField();
  }

  /** What is filled in is judged, so that nothing right is lost by giving up. */
  protected show(): void {
    if (!this.busy() && !this.tooSoon()) {
      this.judge();
      this.leaveField();
    }
  }

  protected rule(ask: string, right: boolean): void {
    if (this.busy() || this.tooSoon()) {
      return;
    }
    this.change({ rulings: { ...this.entry()!.rulings, [ask]: right } });
    if (!this.check()) {
      this.tellParts();
    } else if (!this.unruled()) {
      this.judge();
    }
  }

  /** Asks how the answer went, which changes nothing on the server and can be asked again. */
  private judge(): void {
    this.request?.unsubscribe();
    this.leaveParts();
    const number = this.number()!;
    const given = givenOf(this.entry()!);
    this.busy.set('check');
    this.problem.set(null);
    this.request = this.api.check(this.which(), this.quiz()!.version, number, given).subscribe({
      next: (check) => {
        this.busy.set(null);
        this.shownAt = performance.now();
        this.answered.set({ number, check });
        // Kept by the names of the open question, as the answer is.
        const open = this.quiz()!.questions[number - 1].design;
        const result = check.result?.shares
          ? { ...check.result, shares: renamed(check.result.shares, check.design, open) }
          : check.result;
        this.change({ sent: true, result });
        this.focus(this.unruled() ? '.ruling button' : '.go');
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  protected next(): void {
    if (this.tooSoon()) {
      return;
    }
    const progress = this.progress()!;
    const page = this.page();
    this.leaveParts();
    this.answered.set(null);
    this.clued.set(null);
    this.submit.set(null);
    this.changed.set(false);
    this.set(page ? { ...progress, passed: page.index + 1 } : { ...progress, at: progress.at + 1 });
    this.shownAt = performance.now();
    this.enter();
    this.top();
  }

  /** Has the server keep the best of a round with all questions. */
  protected keep(): void {
    if (this.saving()) {
      return;
    }
    const { entries, version } = this.progress()!;
    this.saving.set(true);
    this.problem.set(null);
    this.keeping = this.api
      .keep(
        this.which(),
        version,
        entries.map((entry) => (entry.sent ? givenOf(entry) : null)),
      )
      .subscribe({
        next: (kept) => {
          this.saving.set(false);
          this.set({ ...this.progress()!, kept, saved: true });
        },
        error: (error: unknown) => {
          this.saving.set(false);
          // A page says nothing of it: it is tried again with the result.
          if (!this.page()) {
            this.failed(error);
          }
        },
      });
  }

  protected again(onlyWrong: boolean): void {
    if (this.saving() || this.tooSoon()) {
      return;
    }
    const quiz = this.quiz()!;
    const progress = this.progress()!;
    this.answered.set(null);
    this.clued.set(null);
    this.submit.set(null);
    this.set(onlyWrong ? beginWrong(quiz, progress) : { ...begin(quiz), kept: progress.kept });
    this.shownAt = performance.now();
    this.enter();
    this.top();
  }

  protected recover(): void {
    if (this.loadError()) {
      this.load();
    } else if (this.problem()) {
      // What was pressed is not sent by itself; what is only fetched is.
      this.enter();
    }
  }

  /** A held key presses once: it must not go on through the questions. */
  protected keyDown(event: KeyboardEvent): void {
    const target = event.target as Element;
    if (event.repeat && (event.key === 'Enter' || event.key === ' ') && target.closest('button')) {
      event.preventDefault();
    }
  }

  private tooSoon(): boolean {
    return performance.now() - this.shownAt < GLANCE;
  }

  private top(): void {
    const scroll = this.scroll()?.nativeElement;
    if (scroll) {
      scroll.scrollTop = 0;
    }
    this.focus('h1');
  }

  private leaveField(): void {
    this.host.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }

  private focus(selector: string): void {
    afterNextRender(
      () => this.host.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true }),
      { injector: this.injector },
    );
  }
}
