import { InjectionToken } from '@angular/core';

export type GameViews = typeof import('./game-views');

export const FETCH_GAME_VIEWS = new InjectionToken('fetch the game views', {
  factory: () => () => import('./game-views') as Promise<GameViews>,
});
