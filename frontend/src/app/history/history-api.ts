import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { DesignSolution, Design } from '../game/design/design';
import { Block } from '../game/game-state';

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
  /** A question has either `design`, or `content` and `input`. */
  design?: Design;
  content?: Block[];
  input?: Block;
  solution?: Block | DesignSolution;
  /** Missing without an answer; `share` and `points` also if the player was not in the question. */
  answer?: unknown;
  share?: number;
  points?: number;
}

export interface HostedPlayer {
  place: number;
  /** Missing once the player has deleted their account. */
  nickname?: string;
  points: number;
  you?: boolean;
}

export interface GameDetail extends ListedGame {
  questions?: PlayedQuestion[];
  players?: HostedPlayer[];
}

export interface GameList {
  games: ListedGame[];
  /** What to ask for the following page with; missing on the last one. */
  next?: string;
}

/** A type that fixes its options, whose texts the app translates by the type's id. */
export interface FixedType {
  id: string;
  options: { id: string; text: string }[];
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

  fixedTypes(): Observable<FixedType[]> {
    return this.get('/api/question-types').pipe(
      map((body) => {
        const types = (body as { questionTypes?: unknown } | null)?.questionTypes;
        if (!Array.isArray(types)) {
          return [];
        }
        return (types as { id: string; input?: { options?: unknown } }[]).flatMap((type) =>
          Array.isArray(type.input?.options)
            ? [{ id: type.id, options: type.input.options as FixedType['options'] }]
            : [],
        );
      }),
    );
  }

  private get(url: string): Observable<unknown> {
    return this.http.get<unknown>(url, { timeout: REQUEST_TIMEOUT });
  }
}
