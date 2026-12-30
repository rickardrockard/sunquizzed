import { DOCUMENT, DestroyRef, effect, inject, untracked } from '@angular/core';
import { GameSession } from '../game-session';

/**
 * Calls `again` when a file that could not be had may be had now: the browser is back online, or
 * in a live game the server is back.
 */
export function onRecovery(again: () => void): void {
  const window = inject(DOCUMENT).defaultView!;
  window.addEventListener('online', again);
  inject(DestroyRef).onDestroy(() => window.removeEventListener('online', again));
  // Only in a live game: the editor and the history have none.
  const session = inject(GameSession, { optional: true });
  if (session) {
    let status = session.status();
    effect(() => {
      const now = session.status();
      const back = status === 'lost' && now === 'live';
      status = now;
      if (back) {
        untracked(again);
      }
    });
  }
}
