import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { Design, DesignCounts, DesignSolution } from '../game/design/design';

/** The history as the server gives it, see "History" in docs/contracts/accounts.md. */
export type Kind = 'played' | 'hosted';

interface Game {
  gameId: string;
  finishedAt: string;
  quizTitle: string;
  playerCount: number;
  questionsPlayed: number;
  questionCount: number;
}

/** A game in the list. What is of one kind only is missing in the other. */
export interface ListedGame extends Game {
  place?: number;
  points?: number;
  correct?: number;
}

export interface PlayedQuestion {
  number: number;
  /** With clues, that of the step at which the player answered. */
  maxPoints: number;
  design: Design;
  solution?: DesignSolution;
  /** Missing without an answer; `share` and `points` also if the player was not in the question. */
  answer?: unknown;
  share?: number;
  /** With several parts: how right each is, by ask, and then by block where it has several. */
  shares?: Record<string, Record<string, number>>;
  points?: number;
}

/** A question of a hosted game, see docs/contracts/history.md. What is not known is missing. */
export interface HostedQuestion {
  number: number;
  design: Design;
  solution?: DesignSolution;
  counts?: DesignCounts;
  /** Who were in the question and have a judged answer. */
  players?: number;
  /** How many of them had it right; of a question with several parts `share` instead. */
  right?: number;
  share?: number;
}

export interface HostedPlayer {
  place: number;
  /** Missing once the player has deleted their account. */
  nickname?: string;
  points: number;
  you?: boolean;
}

export interface GameDetail extends ListedGame {
  /** Of a played game; a hosted one has `HostedQuestion`s under the same name. */
  questions?: PlayedQuestion[] | HostedQuestion[];
  players?: HostedPlayer[];
}

export interface GameList {
  games: ListedGame[];
  /** What to ask for the following page with; missing on the last one. */
  next?: string;
}

@Service()
export class HistoryApi {
  private readonly http = inject(HttpClient);

  list(kind: Kind, before?: string): Observable<GameList> {
    const query = before ? `?before=${encodeURIComponent(before)}` : '';
    return this.get(`/api/results/${kind}${query}`).pipe(
      map((body) => {
        const list = body as GameList | null;
        if (!Array.isArray(list?.games)) {
          throw new Error('Unexpected response for a history');
        }
        return list;
      }),
    );
  }

  game(kind: Kind, gameId: string): Observable<GameDetail> {
    return this.get(`/api/results/${kind}/${encodeURIComponent(gameId)}`).pipe(
      map((body) => {
        const game = body as GameDetail | null;
        if (!Array.isArray(kind === 'played' ? game?.questions : game?.players)) {
          throw new Error('Unexpected response for a game of a history');
        }
        return game!;
      }),
    );
  }

  private get(url: string): Observable<unknown> {
    return this.http.get<unknown>(url, { timeout: REQUEST_TIMEOUT });
  }
}
