import { HttpClient, HttpHeaders } from '@angular/common/http';
import { REQUEST_TIMEOUT, toProblem } from '../../api/problem';

/** At most this often is what is filled in sent to the server. */
export const DRAFT_PAUSE = 1000;
/**
 * A change that the pause still holds when the clock ends is lost, so the last one goes this long
 * before, and from then on they come closer together: a shared run takes three at once.
 */
export const HURRY = 1500;
const HURRIED_PAUSE = 600;

interface Draft {
  pin: string;
  token: string;
  questionNumber: number;
  answer: unknown;
}

/**
 * Keeps what is filled in and not sent on the server: at most once a second, the last one, and at
 * once when the page is about to be hidden. What gets no answer from the server is tried again.
 */
export class Drafts {
  private waiting: Draft | null = null;
  private sending = 0;
  /** The last one posted. */
  private latest: Draft | null = null;
  /** Two were on their way at once: the server may have taken the older one last. */
  private overtaken = false;
  /** Counts the answers that were sent: a draft from before one is over. */
  private round = 0;
  private sentAt = -Infinity;
  /** When the clock ends, by `Date.now()`. */
  private end = Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly hidden = () => {
    if (document.visibilityState === 'hidden') {
      this.post();
    }
  };

  constructor(
    private readonly http: HttpClient,
    private readonly url = (pin: string) => `/api/games/${encodeURIComponent(pin)}/draft`,
    private readonly pause = DRAFT_PAUSE,
  ) {
    document.addEventListener('visibilitychange', this.hidden);
  }

  keep(draft: Draft): void {
    this.waiting = draft;
    this.schedule();
  }

  /** The clock of the question ends then, or never. */
  closes(at: number | null): void {
    this.end = at ?? Infinity;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.schedule();
  }

  /** The answer is sent: there is no more to keep. */
  cancel(): void {
    this.waiting = null;
    this.latest = null;
    this.overtaken = false;
    this.round++;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  stop(): void {
    this.cancel();
    document.removeEventListener('visibilitychange', this.hidden);
  }

  private schedule(): void {
    if (!this.timer && !this.sending && this.waiting) {
      const now = Date.now();
      // Past the end, what is left belongs to a clock that is not known yet.
      const hurried = now < this.end ? this.end - HURRY : Infinity;
      const due = Math.min(
        this.sentAt + this.pause,
        Math.max(hurried, this.sentAt + HURRIED_PAUSE),
      );
      const wait = due - now;
      if (wait <= 0) {
        this.post();
      } else {
        this.timer = setTimeout(() => this.post(), wait);
      }
    }
  }

  private post(): void {
    const draft = this.waiting;
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!draft) {
      return;
    }
    this.waiting = null;
    this.latest = draft;
    this.overtaken ||= this.sending > 0;
    this.sending++;
    this.sentAt = Date.now();
    const round = this.round;
    const done = (error?: unknown) => {
      this.sending--;
      if (round === this.round && error && toProblem(error).outcomeUnknown) {
        this.waiting ??= draft;
      }
      if (!this.sending && this.overtaken) {
        this.overtaken = false;
        this.waiting ??= this.latest;
      }
      this.schedule();
    };
    const { pin, token, questionNumber, answer } = draft;
    this.http
      .put(
        this.url(pin),
        { questionNumber, answer },
        { headers: new HttpHeaders({ 'Game-Token': token }), timeout: REQUEST_TIMEOUT },
      )
      .subscribe({ next: () => done(), error: done });
  }
}
