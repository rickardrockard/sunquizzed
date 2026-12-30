import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { PlayerEntry } from '../game/game-state';
import { Icon } from '../ui/icon';

/** A row of the list: a player, or one who has just been removed. */
export interface PlayerRow extends PlayerEntry {
  removed: boolean;
}

/**
 * The players of a game, each with a button that removes them, in the lobby and during the game.
 * Nothing that changes about a player changes the size of the row: the next one would move.
 */
@Component({
  selector: 'app-player-list',
  imports: [Icon, TranslatePipe],
  template: `
    <ul class="players">
      @for (player of rows(); track player.id) {
        <li
          [class.gone]="!player.connected || player.removed"
          [class.removed]="player.removed"
          [attr.data-player]="player.id"
        >
          <span class="name">
            <span class="nickname verbatim">{{ player.nickname }}</span>
            <!-- There when connected too, unseen: a long name leaves no room to add it to. -->
            <span class="away small soft" [class.unseen]="player.connected">
              <app-icon name="offline" />{{ 'host.notConnected' | translate }}
            </span>
            <!-- Over the name, so nothing moves, and away from the button that was pressed. -->
            @if (asking() === player.id && !player.removed) {
              <button
                type="button"
                class="confirm"
                [attr.aria-label]="'host.confirmRemove' | translate: { name: player.nickname }"
                (click)="confirmation.emit({ id: player.id, byKeyboard: $event.detail === 0 })"
                (keydown.enter)="once($event)"
              >
                <span class="verbatim">{{ player.nickname }}</span>
                <strong class="small">
                  <app-icon name="trash" />{{ 'host.removeAsk' | translate }}
                </strong>
              </button>
            }
          </span>
          <!-- On the edge of the row, so that nothing in it moves. -->
          @if (player.removed) {
            <span class="tag small">{{ 'host.removed' | translate }}</span>
          }
          <button
            type="button"
            class="button quiet square"
            [attr.aria-label]="
              (player.removed ? 'host.removedName' : 'host.remove')
                | translate: { name: player.nickname }
            "
            [attr.aria-disabled]="player.removed"
            (click)="removal.emit(player.id)"
          >
            <app-icon name="cross" />
          </button>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    .players {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(11em, 100%), 1fr));
      gap: var(--space-3);
      align-content: start;
    }
    li {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      min-width: 0;
      padding: var(--space-1) var(--space-1) var(--space-1) min(var(--space-4), 4vw);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-pill);
      background: var(--color-surface);
    }
    li.gone {
      border-style: dashed;
      border-color: var(--color-edge);
    }
    .name {
      position: relative;
      display: flex;
      flex: 1;
      flex-direction: column;
      justify-content: center;
      min-width: 0;
    }
    /*
     * As wide inside as the name it lies over, so that the name breaks as it did there, and no
     * higher than the row. It ends before the button that was pressed.
     */
    .confirm {
      --edge: var(--border-width-strong);
      --pad: min(var(--space-4), 4vw);
      position: absolute;
      inset-block: calc(-1 * var(--space-1));
      inset-inline: calc(-1 * var(--pad)) calc(-1 * var(--edge));
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: flex-start;
      padding: 0 0 0 calc(var(--pad) - var(--edge));
      border: var(--edge) solid var(--color-wrong);
      border-radius: var(--radius-medium);
      background: var(--color-wrong-wash);
      color: var(--color-ink);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .confirm strong {
      display: flex;
      align-items: center;
      gap: var(--space-1);
    }
    .removed .nickname {
      text-decoration: line-through;
    }
    .tag {
      position: absolute;
      top: 0;
      inset-inline-end: var(--space-7);
      translate: 0 -50%;
      padding-inline: var(--space-2);
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-pill);
      background: var(--color-surface);
      line-height: var(--line-tight);
    }
    .away {
      display: flex;
      align-items: center;
      gap: var(--space-1);
    }
    .unseen {
      visibility: hidden;
    }
    /* In the middle of the row all the same, moved there without taking part in the layout. */
    .nickname:has(+ .unseen) {
      translate: 0 calc(var(--text-small) * var(--line-body) / 2);
    }
  `,
})
export class PlayerList {
  readonly rows = input.required<PlayerRow[]>();
  /** The id of the player whose button was pressed, also one who is already removed. */
  readonly removal = output<string>();
  /** The player whose removal is being asked about, and confirmed here. */
  readonly asking = input<string | null>(null);
  readonly confirmation = output<{ id: string; byKeyboard: boolean }>();

  /** A held key would answer the question that its first press asked. */
  protected once(event: Event): void {
    if ((event as KeyboardEvent).repeat) {
      event.preventDefault();
    }
  }
}
