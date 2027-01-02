import { HttpClient, HttpHeaders } from '@angular/common/http';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Observable, Subscription, catchError, tap, throwError, timer } from 'rxjs';
import { Problem, toProblem } from '../api/problem';
import { ANSWER_TIMEOUT, GameApi } from '../game/game-api';
import { GameSession } from '../game/game-session';
import { GameState } from '../game/game-state';
import { RunApi, shareUrl } from './share-api';

/** How long after a failed request the next one follows. */
const RETRY = 2000;
/** The server closes a question a second after its time; then the page asks. */
const AFTER = 1100;

/**
 * One's own run of a shared quiz, with the signals of a live game, so that the player's screens
 * show it as they are. The server keeps the run and its clock: the page asks for it again after
 * each thing done, when a clock runs out, and when it comes back into view or online.
 */
@Injectable()
export class ShareSession extends GameSession {
  override readonly selfPaced = true;

  private readonly runs = inject(RunApi);
  /** Why the run could not be fetched, while it is tried again. */
  readonly problem = signal<Problem | null>(null);
  /** A press to go on is under way, and why the last one did not arrive. */
  readonly going = signal(false);
  private fetching: Subscription | null = null;
  private again: Subscription | null = null;

  constructor() {
    super();
    const look = () => {
      if (document.visibilityState === 'visible') {
        this.refresh();
      }
    };
    const online = () => this.refresh();
    document.addEventListener('visibilitychange', look);
    addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', look);
      removeEventListener('online', online);
    });
  }

  protected override connect(): void {
    this.refresh();
  }

  protected override leave(): void {
    this.fetching?.unsubscribe();
    this.again?.unsubscribe();
    super.leave();
  }

  /** Asks the server where the run is. */
  refresh(): void {
    const current = this.current;
    if (!current) {
      return;
    }
    this.fetching?.unsubscribe();
    this.again?.unsubscribe();
    this.fetching = this.runs.run(current.pin, current.token).subscribe({
      next: (state) => this.take(state),
      error: (error: unknown) => this.failed(toProblem(error)),
    });
  }

  private take(state: GameState): void {
    this.problem.set(null);
    this.going.set(false);
    this.receive({ ...state, role: 'player', playing: true });
    const left = state.question?.readingTimeLeftMillis ?? state.question?.timeLeftMillis;
    if (left !== undefined && state.state !== 'QUESTION_CLOSED' && state.state !== 'FINISHED') {
      // The reading ends with its time, a question a moment after.
      const wait = left + (state.state === 'QUESTION_OPEN' ? AFTER : 100);
      this.again = timer(wait).subscribe(() => this.refresh());
    }
    if (state.state === 'FINISHED') {
      this.standings();
    }
  }

  /** The end screen shows the scoreboard, which the run does not hold. */
  private standings(): void {
    const { pin, token } = this.current!;
    this.fetching = this.runs.board(pin, token).subscribe({
      next: (board) =>
        this.state.update((state) => ({
          ...state!,
          me: state!.me && { ...state!.me, rank: board.me?.rank ?? state!.me.rank },
          leaderboard: board.leaderboard.map((row) => ({
            rank: row.rank,
            // Without a name, its number tells it from the others.
            nickname: row.nickname ?? `#${row.number}`,
            points: row.points,
            gained: 0,
          })),
        })),
      // The end is shown without it.
      error: () => undefined,
    });
  }

  private failed(problem: Problem): void {
    this.going.set(false);
    if (problem.code === 'share_not_found' || problem.code === 'player_removed') {
      this.end(problem.code === 'player_removed' ? 'player_removed' : 'game_not_found');
      return;
    }
    this.problem.set(problem);
    this.status.set('lost');
    this.again = timer(RETRY).subscribe(() => this.refresh());
  }

  /** On from a closed question, or from a page. */
  next(): void {
    this.advance();
  }

  override nextClue(): void {
    this.advance(this.state()?.question?.step);
  }

  private advance(step?: number): void {
    const current = this.current;
    const state = this.state();
    if (!current || !state || this.going()) {
      return;
    }
    this.going.set(true);
    this.runs
      .advance(
        current.pin,
        current.token,
        state.state,
        state.questionNumber,
        step,
        state.page?.number,
      )
      // Also a press that did not arrive, or came twice: the run says where it is.
      .subscribe({ next: () => this.refresh(), error: () => this.refresh() });
  }
}

/** An answer goes to the run, whose state then says what it gave. */
@Injectable()
export class ShareApi extends GameApi {
  private readonly client = inject(HttpClient);
  private readonly session = inject(ShareSession);

  override answer(
    id: string,
    token: string,
    questionNumber: number,
    answer: unknown,
  ): Observable<unknown> {
    const headers = new HttpHeaders({ 'Game-Token': token });
    return this.client
      .post(
        `${shareUrl(id)}/run/answers`,
        { questionNumber, answer },
        { headers, timeout: ANSWER_TIMEOUT },
      )
      .pipe(
        tap(() => this.session.refresh()),
        catchError((error: unknown) => {
          if (!toProblem(error).outcomeUnknown) {
            this.session.refresh();
          }
          return throwError(() => error);
        }),
      );
  }
}
