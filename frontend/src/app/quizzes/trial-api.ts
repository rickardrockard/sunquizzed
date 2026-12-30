import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { Role } from '../game/game-state';
import { tokenKey } from '../game/game-tokens';

/** The commands of a trial alone: they come with its page, not with the first load. */
@Service()
export class TrialApi {
  private readonly http = inject(HttpClient);

  /** A game that is played alone, with its one player in it already. */
  create(quizId: string): Observable<{ pin: string; token: string; playerToken: string }> {
    const sent = { quizId, trial: true };
    return this.http.post('/api/games', sent, { timeout: REQUEST_TIMEOUT }).pipe(
      map((body) => {
        const game = body as { pin?: unknown; token?: unknown; playerToken?: unknown } | null;
        const { pin, token, playerToken } = game ?? {};
        if (
          typeof pin !== 'string' ||
          !/^\d{6}$/.test(pin) ||
          typeof token !== 'string' ||
          typeof playerToken !== 'string'
        ) {
          throw new Error('Unexpected response for a new trial');
        }
        return { pin, token, playerToken };
      }),
    );
  }

  /**
   * Ends it, for a page that is being left: the request outlives the page. Nothing waits for it,
   * and a trial that it does not reach ends by itself.
   */
  finishOnLeave(pin: string, token: string): void {
    const proof = /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1];
    void fetch(`/api/games/${pin}/finish`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Game-Token': token, ...(proof && { 'X-XSRF-TOKEN': decodeURIComponent(proof) }) },
    }).catch(() => undefined);
  }

  /**
   * Kept for this tab, which its frames share, and seen by no other tab and by no list of running
   * games. False if the browser refuses to store it, as the frames then cannot have it.
   */
  keep(role: Role, pin: string, token: string): boolean {
    try {
      sessionStorage.setItem(tokenKey(role, pin), token);
      return true;
    } catch {
      return false;
    }
  }
}
