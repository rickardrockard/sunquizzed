import { Service, inject } from '@angular/core';
import { filter, take } from 'rxjs';
import { formatPin } from './game-state';
import { GameTokens } from './game-tokens';
import { LiveConnection } from './live-connection';

export interface RunningGame {
  pin: string;
  shownPin: string;
  title: string;
}

/** The games under way that this browser is the host of, so that a host who left finds them. */
@Service()
export class RunningGames {
  private readonly tokens = inject(GameTokens);
  private readonly connection = inject(LiveConnection);

  /**
   * Asks the server about each game that there is a token for, one answer each and then no more: a
   * host who stays connected keeps a game alive. Emits a game as it is found to be under way.
   */
  find(found: (game: RunningGame) => void): () => void {
    const subscriptions = this.tokens.hosted().map(({ pin, token }) =>
      this.connection
        .watch(token)
        .pipe(
          filter((event) => event.kind !== 'lost'),
          take(1),
        )
        .subscribe((event) => {
          if (event.kind === 'refused') {
            this.tokens.forget('host', pin, token);
          } else if (event.kind === 'state' && event.state.state !== 'FINISHED') {
            found({ pin, shownPin: formatPin(pin), title: event.state.quizTitle });
          }
        }),
    );
    return () => subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}
