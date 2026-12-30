import { Injectable, inject } from '@angular/core';
import { PreloadingStrategy, Route, Router } from '@angular/router';
import { Observable, of } from 'rxjs';

/** The start page and the player's page: where players arrive. */
const PLAYER_PAGE = /^\/(play)?([/?#]|$)/;

/**
 * Fetches the lazy pages ahead of time, but not while on a page where players arrive: many phones on
 * one network would fetch the host's pages while joining. The router asks again after each move, so
 * the rest comes at the first move elsewhere.
 */
@Injectable({ providedIn: 'root' })
export class PreloadAfterPlayerPages implements PreloadingStrategy {
  private readonly router = inject(Router);

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    return PLAYER_PAGE.test(this.router.url) ? of(null) : load();
  }
}
