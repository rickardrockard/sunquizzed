import { HttpClient, HttpHeaders } from '@angular/common/http';
import { REQUEST_TIMEOUT } from '../../api/problem';

/** At most this often is what is filled in sent to the server. */
export const DRAFT_PAUSE = 1000;

interface Draft {
  pin: string;
  token: string;
  questionNumber: number;
  answer: unknown;
}

/**
 * Keeps what is filled in and not sent on the server: at most once a second, the last one, and at
 * once when the page is about to be hidden. Without luck it is tried with the next change.
 */
export class Drafts {
  private waiting: Draft | null = null;
  private sending = false;
  private sentAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly hidden = () => {
    if (document.visibilityState === 'hidden') {
      this.post();
    }
  };

  constructor(private readonly http: HttpClient) {
    document.addEventListener('visibilitychange', this.hidden);
  }

  keep(draft: Draft): void {
    this.waiting = draft;
    this.schedule();
  }

  /** The answer is sent: there is no more to keep. */
  cancel(): void {
    this.waiting = null;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  stop(): void {
    this.cancel();
    document.removeEventListener('visibilitychange', this.hidden);
  }

  private schedule(): void {
    if (!this.timer && !this.sending && this.waiting) {
      const wait = this.sentAt + DRAFT_PAUSE - Date.now();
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
    this.sending = true;
    this.sentAt = Date.now();
    const done = () => {
      this.sending = false;
      this.schedule();
    };
    const { pin, token, questionNumber, answer } = draft;
    this.http
      .put(
        `/api/games/${encodeURIComponent(pin)}/draft`,
        { questionNumber, answer },
        { headers: new HttpHeaders({ 'Game-Token': token }), timeout: REQUEST_TIMEOUT },
      )
      .subscribe({ next: done, error: done });
  }
}
