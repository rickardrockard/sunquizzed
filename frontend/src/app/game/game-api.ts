import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { Phase, Ruling } from './game-state';

export const ANSWER_TIMEOUT = 4000;

/** The commands of a live game. No request is ever sent again by itself. */
@Service()
export class GameApi {
  private readonly http = inject(HttpClient);

  create(quizId: string): Observable<{ pin: string; token: string }> {
    return this.http.post('/api/games', { quizId }, { timeout: REQUEST_TIMEOUT }).pipe(
      map((body) => {
        const game = body as { pin?: unknown; token?: unknown } | null;
        if (typeof game?.pin !== 'string' || typeof game.token !== 'string') {
          throw new Error('Unexpected response for a new game');
        }
        return { pin: game.pin, token: game.token };
      }),
    );
  }

  /** `asAccount` when the page showed the player as logged in: never a silent guest then. */
  join(pin: string, joinId: string, nickname: string, asAccount: boolean): Observable<string> {
    const body = { joinId, nickname, ...(asAccount && { asAccount }) };
    return this.http.post(`${gameUrl(pin)}/players`, body, { timeout: REQUEST_TIMEOUT }).pipe(
      map((body) => {
        const token = (body as { token?: unknown } | null)?.token;
        if (typeof token !== 'string') {
          throw new Error('Unexpected response when joining');
        }
        return token;
      }),
    );
  }

  /**
   * The same answer to the same question can be sent again, so a lost response is no harm. It does
   * not wait long for one: a question lasts seconds.
   */
  answer(pin: string, token: string, questionNumber: number, answer: unknown): Observable<unknown> {
    const body = { questionNumber, answer };
    return this.http.post(`${gameUrl(pin)}/answers`, body, {
      ...as(token),
      timeout: ANSWER_TIMEOUT,
    });
  }

  /** Takes the step after the state named. */
  advance(
    pin: string,
    token: string,
    state: Phase,
    questionNumber: number,
    step?: number,
    page?: number,
  ): Observable<unknown> {
    // With clues, `step` is the one shown, and on a page `page` is, so that a press that arrives
    // twice moves one step.
    const body = { state, questionNumber, ...(step && { step }), ...(page && { page }) };
    return this.http.post(`${gameUrl(pin)}/advance`, body, as(token));
  }

  /** The last ruling on a key counts, so the same one can be sent again. */
  rule(pin: string, token: string, questionNumber: number, rulings: Ruling[]): Observable<unknown> {
    return this.http.post(`${gameUrl(pin)}/rulings`, { questionNumber, rulings }, as(token));
  }

  finish(pin: string, token: string): Observable<unknown> {
    return this.http.post(`${gameUrl(pin)}/finish`, null, as(token));
  }

  lock(pin: string, token: string, locked: boolean): Observable<unknown> {
    return this.http.put(`${gameUrl(pin)}/lock`, { locked }, as(token));
  }

  removePlayer(pin: string, token: string, playerId: string): Observable<unknown> {
    return this.http.delete(`${gameUrl(pin)}/players/${encodeURIComponent(playerId)}`, as(token));
  }
}

function gameUrl(pin: string): string {
  return `/api/games/${encodeURIComponent(pin)}`;
}

function as(token: string) {
  return { headers: new HttpHeaders({ 'Game-Token': token }), timeout: REQUEST_TIMEOUT };
}
