import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import type { GameState, Phase } from '../game/game-state';

export interface Row {
  rank: number;
  /** Tells the run apart, also when its account is gone and it has no name. */
  number: number;
  nickname?: string;
  points: number;
}

export interface Board {
  title: string;
  questionCount: number;
  open: boolean;
  finished: number;
  leaderboard: Row[];
  me?: Row;
}

export const shareUrl = (id: string) => `/api/shares/${encodeURIComponent(id)}`;

const as = (token: string | null) => ({
  ...(token ? { headers: new HttpHeaders({ 'Game-Token': token }) } : {}),
  timeout: REQUEST_TIMEOUT,
});

/** What anyone with the link may do, see "Sharing by a link" in docs/contracts/alone.md. */
@Service()
export class RunApi {
  private readonly http = inject(HttpClient);

  board(id: string, token: string | null): Observable<Board> {
    return this.http.get<Board>(`${shareUrl(id)}/board`, as(token));
  }

  start(id: string, joinId: string, nickname: string, asAccount: boolean): Observable<string> {
    const body = { joinId, nickname, ...(asAccount && { asAccount }) };
    return this.http
      .post<{ token: string }>(`${shareUrl(id)}/runs`, body, { timeout: REQUEST_TIMEOUT })
      .pipe(map(({ token }) => token));
  }

  run(id: string, token: string): Observable<GameState> {
    return this.http.get<GameState>(`${shareUrl(id)}/run`, as(token));
  }

  advance(
    id: string,
    token: string,
    state: Phase,
    questionNumber: number,
    step?: number,
    page?: number,
  ) {
    const body = { state, questionNumber, ...(step && { step }), ...(page && { page }) };
    return this.http.post(`${shareUrl(id)}/run/advance`, body, as(token));
  }
}
