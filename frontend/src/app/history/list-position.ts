import { Service } from '@angular/core';
import { GameList, Kind } from './history-api';

/** A list as far as it was shown, and the game that was opened from it. */
export interface ListPosition extends GameList {
  kind: Kind;
  owner: string;
  opened: string;
}

/** So that coming back from a game finds the list where it was left, however long it is. */
@Service()
export class ListPositions {
  private kept: ListPosition | null = null;

  keep(position: ListPosition): void {
    this.kept = position;
  }

  /** Once: a later visit asks the server again. Whose it is, the caller has to check. */
  take(kind: Kind): ListPosition | null {
    const kept = this.kept;
    this.kept = null;
    return kept?.kind === kind ? kept : null;
  }
}
