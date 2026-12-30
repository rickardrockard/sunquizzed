import { Service, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, map } from 'rxjs';
import { GameApi } from './game-api';
import { GameTokens } from './game-tokens';

/** Opens a game of a quiz and takes the host to it. */
@Service()
export class GameStarter {
  private readonly api = inject(GameApi);
  private readonly tokens = inject(GameTokens);
  private readonly router = inject(Router);

  start(quizId: string): Observable<void> {
    return this.api.create(quizId).pipe(
      map(({ pin, token }) => {
        this.tokens.set('host', pin, token);
        void this.router.navigate(['/host', pin]);
      }),
    );
  }
}
