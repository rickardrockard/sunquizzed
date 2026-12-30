import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { toProblem } from '../api/problem';
import { GameSession } from '../game/game-session';
import { GameTokens } from '../game/game-tokens';
import { MyGames } from '../game/my-games';
import { lastLogout } from '../play/join-draft';

/**
 * How a page of the host gets into its game. Provided by the page's component, after `GameSession`.
 */
@Injectable()
export class HostEntry {
  private readonly session = inject(GameSession);
  private readonly tokens = inject(GameTokens);
  private readonly myGames = inject(MyGames);
  private readonly destroyRef = inject(DestroyRef);

  private pin = '';
  /** What the host's commands are sent with. */
  token: string | null = null;
  /** False once it is known that this browser cannot be the host, or that it cannot be told. */
  readonly hosting = signal(true);
  /** The host may have started the game with an account that is not logged in here. */
  readonly needsLogin = signal(false);
  /** Why the server could not be asked whether the game is the user's. */
  readonly lookUpError = signal<unknown>(null);

  enter(pin: string): void {
    this.pin = pin;
    this.token = this.tokens.get('host', pin);
    if (this.token) {
      this.session.follow('host', pin, this.token);
    } else {
      this.lookUp();
    }
  }

  /** No proof of being the host here. A user who started the game elsewhere gets it from the server. */
  lookUp(): void {
    this.hosting.set(true);
    this.needsLogin.set(false);
    this.lookUpError.set(null);
    const since = lastLogout();
    this.myGames
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (games) => {
          const mine = games.find((game) => game.role === 'host' && game.pin === this.pin);
          if (mine && this.myGames.keep(mine, since)) {
            this.token = mine.token;
            this.session.follow('host', this.pin, mine.token);
          } else {
            this.hosting.set(false);
          }
        },
        error: (error: unknown) => {
          this.hosting.set(false);
          if (toProblem(error).code === 'login_required') {
            this.needsLogin.set(true);
          } else {
            this.lookUpError.set(error);
          }
        },
      });
  }

  recover(): void {
    if (this.lookUpError()) {
      this.lookUp();
    }
  }
}
