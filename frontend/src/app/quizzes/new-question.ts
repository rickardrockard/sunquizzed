import { Service, signal } from '@angular/core';

/** A question of the old kind that the studio's page asks the quiz's page to open. */
@Service()
export class NewQuestion {
  /** The id of its type, empty for the first one offered, or null when none is asked for. */
  readonly type = signal<string | null>(null);
}
