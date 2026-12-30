import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { lastLogout } from '../play/join-draft';
import { Role, formatPin } from './game-state';
import { GameTokens } from './game-tokens';

export interface MyGame {
  pin: string;
  shownPin: string;
  role: Role;
  token: string;
  title: string;
}

/** The unfinished games of the account, which any browser that its user logs in on can go on with. */
@Service()
export class MyGames {
  private readonly http = inject(HttpClient);
  private readonly tokens = inject(GameTokens);

  /** Newest first. */
  list(): Observable<MyGame[]> {
    return this.http.get<unknown>('/api/games', { timeout: REQUEST_TIMEOUT }).pipe(map(parse));
  }

  /**
   * Keeps the proof of taking part, as if the game had been joined in this browser. Not if there
   * has been a logout since the list was asked for, whose `lastLogout()` is `since`.
   */
  keep({ role, pin, token }: MyGame, since: string | null): boolean {
    if (lastLogout() !== since) {
      return false;
    }
    this.tokens.set(role, pin, token);
    return true;
  }
}

function parse(body: unknown): MyGame[] {
  const games = (body as { games?: unknown } | null)?.games;
  if (!Array.isArray(games)) {
    throw new Error('Unexpected response from /api/games');
  }
  return games.map((each) => {
    const { pin, role, token, quizTitle } = each as Record<string, unknown>;
    if (typeof pin !== 'string' || typeof token !== 'string') {
      throw new Error('Unexpected response from /api/games');
    }
    return {
      pin,
      shownPin: formatPin(pin),
      role: role === 'host' ? 'host' : 'player',
      token,
      title: String(quizTitle ?? ''),
    };
  });
}
