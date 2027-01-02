import { HttpClient } from '@angular/common/http';
import {
  DestroyRef,
  Injectable,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Subscription, timer } from 'rxjs';
import { Problem, toProblem } from '../api/problem';
import type { Drafts } from '../game/design/drafts';
import { GameApi } from '../game/game-api';
import { GameState } from '../game/game-state';
import { GameSession } from '../game/game-session';
import { SETTLE } from '../game/settle';

/** How long after a failed attempt the next one follows. */
export const RETRY = 1500;

/** What was sent for one question, and how that goes. */
interface Attempt {
  question: number;
  answer: unknown;
  status: 'sending' | 'retrying' | 'sent' | 'refused';
  problem?: Problem;
}

/** What the page keeps through a reload: a draft, or an answer that is on its way. */
interface Kept {
  token: string;
  question: number;
  answer: unknown;
}

/** The code that keeps a draft on the server, which is not in the player page's own download. */
export const FETCH_DRAFTS = new InjectionToken('fetch Drafts', {
  factory: () => () => import('../game/design/drafts'),
});

/** Where drafts go, and at most how often. */
export const DRAFTS_AT = new InjectionToken('where drafts go', {
  factory: () => ({
    url: (pin: string) => `/api/games/${encodeURIComponent(pin)}/draft`,
    pause: 1000,
  }),
});

const keptKey = (pin: string) => `sunquizzed.answer.${pin}`;
/** What is chosen and not yet sent, so that a reload does not lose what was typed. */
const draftKey = (pin: string) => `sunquizzed.draft.${pin}`;

/**
 * The answer of this player to the current question: what is chosen, and getting it to the server.
 * The server takes the same answer again, so it is sent until the server has said yes or no, for
 * as long as the question is open. Provided by the player's component, after `GameSession`.
 */
@Injectable()
export class AnswerSender {
  private readonly api = inject(GameApi);
  private readonly session = inject(GameSession);
  private readonly http = inject(HttpClient);
  private readonly fetchDrafts = inject(FETCH_DRAFTS);
  private readonly draftsAt = inject(DRAFTS_AT);

  private pin = '';
  /** Fetched when there is something to keep. */
  private drafts: Promise<Drafts> | null = null;
  private fetchAgain: Subscription | null = null;
  private readonly draft = signal<{ question: number; answer: unknown } | null>(null);
  private readonly attempt = signal<Attempt | null>(null);
  private request: Subscription | null = null;
  private retry: Subscription | null = null;
  private pause: Subscription | null = null;
  /** The connection has been away, and no state has come since. */
  private lost = false;
  /** The connection has been away, and the draft has not been given to the server since. */
  private unsure = false;
  /** The question whose options were last on the screen, and when they left it. */
  private shown: { question: number; until: number } | null = null;
  private readonly pausing = signal(false);
  /**
   * One question has just replaced another where its options were, as after a lost connection: a
   * press may have been meant for the one before, and none is taken for a moment. That also holds
   * when a result flashed by in between, as when missed states arrive one by one after a stall.
   */
  readonly paused = this.pausing.asReadonly();

  private readonly question = computed(() => this.session.state()?.questionNumber ?? 0);
  private readonly open = computed(() => this.session.state()?.state === 'QUESTION_OPEN');
  private readonly current = computed(() => {
    const attempt = this.attempt();
    return attempt?.question === this.question() ? attempt : null;
  });

  /** The server has the answer: it says so in its state, or said so to the request. */
  readonly sent = computed(
    () => this.session.state()?.answer !== undefined || this.current()?.status === 'sent',
  );
  readonly sending = computed(() => !this.sent() && this.current()?.status === 'sending');
  readonly retrying = computed(() => !this.sent() && this.current()?.status === 'retrying');
  readonly problem = computed(() => (this.sent() ? null : (this.current()?.problem ?? null)));
  /** Nothing more can be chosen: an answer is final. */
  readonly locked = computed(
    () =>
      this.sent() ||
      this.sending() ||
      this.retrying() ||
      this.problem()?.code === 'question_closed' ||
      this.problem()?.code === 'already_answered',
  );
  /** What is chosen or sent for the current question. */
  readonly answer = computed(() => {
    const stored = this.session.state()?.answer;
    if (stored !== undefined) {
      return stored;
    }
    const current = this.current();
    if (current && current.status !== 'refused') {
      return current.answer;
    }
    const draft = this.draft();
    // After a reload in another tab only the server has what was filled in.
    return draft?.question === this.question()
      ? draft.answer
      : (this.session.state()?.draft ?? null);
  });
  /** An answer was sent for the question, which has closed without it. */
  readonly missed = computed(
    () =>
      !this.open() &&
      this.session.state()?.answer === undefined &&
      !!this.current() &&
      this.current()!.status !== 'sent',
  );

  constructor() {
    const online = () => {
      if (this.retry && !this.retry.closed) {
        this.retry.unsubscribe();
        this.again();
      }
    };
    addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => {
      removeEventListener('online', online);
      this.request?.unsubscribe();
      this.retry?.unsubscribe();
      this.pause?.unsubscribe();
      this.fetchAgain?.unsubscribe();
      void this.drafts?.then(
        (drafts) => drafts.stop(),
        () => undefined,
      );
    });
    effect(() => {
      if (this.session.status() === 'lost') {
        this.lost = true;
        this.unsure = true;
      }
    });
    // A change just before the clock ends must not wait for its turn.
    effect(() => {
      const end = this.session.deadline();
      void this.drafts?.then(
        (drafts) => drafts.closes(end),
        () => undefined,
      );
    });
    // With the answer stored, or the question over, there is nothing more to try.
    effect(() => {
      const state = this.session.state();
      if (!state) {
        return;
      }
      const stored = state.answer !== undefined;
      untracked(() => {
        this.follow(state);
        this.takeUpDraft(state);
        this.forgetWhatTheServerLost(state);
        // A restarted server has lost the draft with the question.
        if (this.unsure && state.state === 'QUESTION_OPEN') {
          this.unsure = false;
          this.keepOnServer();
        }
        const attempt = this.attempt();
        if (!attempt) {
          this.takeUpKept();
        } else if (
          attempt.question !== state.questionNumber ||
          state.state !== 'QUESTION_OPEN' ||
          stored
        ) {
          this.retry?.unsubscribe();
          drop(keptKey(this.pin));
        }
      });
    });
  }

  /** The game that the answers are for. */
  game(pin: string): void {
    this.pin = pin;
  }

  /** Keeps what is chosen for the question that the press was made on: here and on the server. */
  choose(question: number, answer: unknown): void {
    if (this.takes(question)) {
      this.draft.set({ question, answer });
      const token = this.session.token();
      if (token) {
        store(draftKey(this.pin), { token, question, answer });
      }
      this.keepOnServer();
    }
  }

  /** Gives the server the draft as it is now; fetching the code for it is tried until it works. */
  private keepOnServer(): void {
    const draft = this.draft();
    const token = this.session.token();
    if (!draft || !token || !this.open() || draft.question !== this.question() || this.sent()) {
      return;
    }
    this.fetchAgain?.unsubscribe();
    this.drafts ??= this.fetchDrafts().then(
      (module) => new module.Drafts(this.http, this.draftsAt.url, this.draftsAt.pause),
    );
    this.drafts.then(
      (drafts) => {
        // Also while the answer is on its way: only the server's having it makes a draft needless.
        if (!this.sent()) {
          const { question, answer } = draft;
          drafts.keep({ pin: this.pin, token, questionNumber: question, answer });
          drafts.closes(this.session.deadline());
        }
      },
      () => {
        this.drafts = null;
        this.fetchAgain?.unsubscribe();
        this.fetchAgain = timer(RETRY).subscribe(() => this.keepOnServer());
      },
    );
  }

  /**
   * Sends an answer to the question that the press was made on. That is not always the newest one:
   * a press can come after the next question has arrived and before it is shown.
   */
  send(question: number, answer: unknown): void {
    if (!this.takes(question) || this.locked() || !this.open()) {
      return;
    }
    this.draft.set({ question, answer });
    // A draft that waits for its turn goes on: if the answer never arrives, it counts.
    this.deliver(question, answer);
  }

  /** Sends what has been chosen. */
  sendChosen(question: number): void {
    const answer = this.answer();
    if (answer !== null) {
      this.send(question, answer);
    }
  }

  /**
   * A restarted server has no answers to a question that was open, and asks it again. That shows as
   * a lower question number, or, if that state was missed, as a state after a lost connection that
   * has no answer to the question. Then only what the server says counts.
   */
  private forgetWhatTheServerLost(state: GameState): void {
    const lost = this.lost;
    this.lost = false;
    const attempt = this.attempt();
    const back = !!attempt && state.questionNumber < attempt.question;
    if (state.questionNumber < (this.draft()?.question ?? 0)) {
      this.draft.set(null);
    }
    // An answer on its way to an open question may still get there, and one that was refused for
    // a closed one is still to be told of.
    const unknown =
      lost &&
      !!attempt &&
      attempt.question === state.questionNumber &&
      state.answer === undefined &&
      (attempt.status === 'sent' ||
        state.state === 'QUESTION_READING' ||
        (state.state === 'QUESTION_OPEN' && attempt.status === 'refused'));
    if (back || unknown) {
      this.request?.unsubscribe();
      this.retry?.unsubscribe();
      this.attempt.set(null);
      drop(keptKey(this.pin));
    }
  }

  private takeUpDraft(state: GameState): void {
    const kept = stored(draftKey(this.pin));
    if (!kept) {
      return;
    }
    if (kept.token !== this.session.token() || kept.question !== state.questionNumber) {
      drop(draftKey(this.pin));
    } else if (this.draft()?.question !== kept.question) {
      this.draft.set({ question: kept.question, answer: kept.answer });
      // A change just before the reload may not have reached the server.
      if (!stored(keptKey(this.pin))) {
        this.keepOnServer();
      }
    }
  }

  private takes(question: number): boolean {
    return question === this.question() && !this.paused();
  }

  private follow(state: GameState): void {
    const now = performance.now();
    if (state.state !== 'QUESTION_OPEN' || state.playing === false) {
      if (this.shown) {
        this.shown.until = Math.min(this.shown.until, now);
      }
      return;
    }
    const before = this.shown;
    if (before && before.question !== state.questionNumber && now - before.until < SETTLE) {
      this.pausing.set(true);
      this.pause?.unsubscribe();
      this.pause = timer(SETTLE).subscribe(() => this.pausing.set(false));
    }
    this.shown = { question: state.questionNumber, until: Infinity };
  }

  private deliver(question: number, answer: unknown): void {
    const token = this.session.token();
    if (!token) {
      return;
    }
    this.request?.unsubscribe();
    this.retry?.unsubscribe();
    // A retry is still a retry while it is under way, so that the message does not flicker.
    const again = this.attempt()?.question === question && this.attempt()?.status === 'retrying';
    this.attempt.set({ question, answer, status: again ? 'retrying' : 'sending' });
    store(keptKey(this.pin), { token, question, answer });
    this.request = this.api.answer(this.pin, token, question, answer).subscribe({
      next: () => {
        this.attempt.set({ question, answer, status: 'sent' });
        drop(keptKey(this.pin));
        this.fetchAgain?.unsubscribe();
        void this.drafts?.then(
          (drafts) => drafts.cancel(),
          () => undefined,
        );
      },
      error: (error: unknown) => this.failed(question, answer, toProblem(error)),
    });
  }

  private failed(question: number, answer: unknown, problem: Problem): void {
    if (problem.code === 'game_not_found' || problem.code === 'player_removed') {
      drop(keptKey(this.pin));
      this.session.end(problem.code);
      return;
    }
    // Nothing is known of what became of it: the same answer can safely go again.
    if (problem.outcomeUnknown && this.open() && this.question() === question) {
      this.attempt.set({ question, answer, status: 'retrying' });
      this.retry = timer(RETRY).subscribe(() => this.again());
      return;
    }
    drop(keptKey(this.pin));
    this.attempt.set({ question, answer, status: 'refused', problem });
  }

  private again(): void {
    const attempt = this.attempt();
    if (attempt && this.open() && this.question() === attempt.question) {
      this.deliver(attempt.question, attempt.answer);
    }
  }

  /** After a reload: an answer that was on its way goes again, if it can still count. */
  private takeUpKept(): void {
    const kept = stored(keptKey(this.pin));
    const state = this.session.state()!;
    if (!kept) {
      return;
    }
    const unstored =
      kept.token === this.session.token() &&
      kept.question === state.questionNumber &&
      state.answer === undefined;
    if (unstored && state.state === 'QUESTION_OPEN') {
      this.deliver(kept.question, kept.answer);
      return;
    }
    drop(keptKey(this.pin));
    if (unstored) {
      // It never arrived, and the question has closed: the player is to be told.
      this.attempt.set({ question: kept.question, answer: kept.answer, status: 'refused' });
    }
  }
}

function stored(key: string): Kept | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null') as Kept | null;
  } catch {
    return null;
  }
}

function store(key: string, kept: Kept): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(kept));
  } catch {
    // The browser refuses to store: a reload then asks for the answer again.
  }
}

function drop(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nothing stored.
  }
}
