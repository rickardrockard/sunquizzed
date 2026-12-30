import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { Block } from '../game-state';
import { items, solutionPairs } from './pairing';

/** The steps by which the rows give up their room, see the styles. */
const STEPS = 3;

/**
 * A pairing question on the host's screen. While it is open, the two lists, each in its own order;
 * once closed, the right pairs and how many players had each.
 */
@Component({
  selector: 'app-pairing-board',
  imports: [Icon, TranslatePipe],
  template: `
    <div #board class="board">
      <!-- One line in both states: nothing moves when the question closes. -->
      @if (pairs(); as pairs) {
        <p class="columns heading">
          <span class="title"><app-icon name="check" />{{ 'board.rightPairs' | translate }}</span>
          <span class="count soft">{{ 'board.hadRight' | translate }}</span>
        </p>
        <ul class="closed">
          @for (pair of pairs; track pair.id) {
            <li class="columns">
              <span class="item verbatim">{{ pair.left }}</span>
              <app-icon class="link" name="next" />
              &ngsp;<span class="visually-hidden">{{ 'board.goesWith' | translate }}</span
              >&ngsp;
              <span class="item verbatim">{{ pair.right }}</span>
              <span class="count number">
                {{ pair.count }}
                &ngsp;<span class="visually-hidden">{{ 'board.hadRight' | translate }}</span>
              </span>
            </li>
          }
        </ul>
      } @else {
        <p class="columns heading">
          <span class="title soft">{{ 'board.match' | translate }}</span>
        </p>
        <!-- Two lists of their own: what stands on one line does not belong together. -->
        <div class="columns open">
          <ul class="left" [attr.aria-label]="'board.leftList' | translate">
            @for (item of left(); track item.id) {
              <li class="item verbatim">{{ item.text }}</li>
            }
          </ul>
          <ul class="right" [attr.aria-label]="'board.rightList' | translate">
            @for (item of right(); track item.id) {
              <li class="item loose verbatim">{{ item.text }}</li>
            }
          </ul>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .board {
      --row-gap: 1.2vh;
      --padding: 0.3em;
      display: flex;
      flex-direction: column;
      gap: var(--row-gap);
    }
    /* The same columns open and closed: the last one is the room of the counts. */
    .columns {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 1.5em minmax(0, 1fr) minmax(2.5em, max-content);
      align-items: stretch;
      column-gap: 0.5em;
    }
    .title {
      display: flex;
      grid-column: 1 / span 2;
      grid-row: 1;
      align-items: center;
      gap: 0.35em;
    }
    /* Over the numbers, and as wide as they are: it may reach into the column beside them. */
    .heading .count {
      grid-column: 3 / span 2;
      grid-row: 1;
      justify-self: end;
      font-size: 0.7em;
    }
    /* As high with the icon of the closed state as without. */
    .heading {
      min-height: 1.5em;
      align-items: center;
      line-height: var(--line-tight);
    }
    ul {
      display: grid;
      grid-auto-rows: 1fr;
      row-gap: var(--row-gap);
    }
    .open .left {
      grid-column: 1;
    }
    .open .right {
      grid-column: 3;
    }
    .item {
      display: flex;
      align-items: center;
      min-width: 0;
      padding: var(--padding) 0.6em;
      border: var(--border-width-strong) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      line-height: var(--line-tight);
    }
    /* The list that the players move into place. */
    .loose {
      border-style: dashed;
      border-color: var(--color-edge);
    }
    .closed .item {
      border-color: var(--color-correct);
      background: var(--color-correct-wash);
    }
    .link {
      align-self: center;
      justify-self: center;
      color: var(--color-correct);
    }
    .closed .count {
      align-self: center;
      text-align: end;
    }
    /* Where the screen would scroll, the rows give up their room step by step, see fit(). */
    .board[data-fit='1'] {
      --row-gap: 0.6vh;
      --padding: 0.15em;
    }
    .board[data-fit='2'] {
      --row-gap: 0.6vh;
      --padding: 0.1em;
      font-size: 0.85em;
    }
    .board[data-fit='3'] {
      --row-gap: 0.4vh;
      --padding: 0;
      font-size: 0.72em;
    }
    /* Little room across, as on a phone. */
    @media (max-width: 30rem) {
      .columns {
        grid-template-columns: minmax(0, 1fr) 1em minmax(0, 1fr) 2em;
        column-gap: 0.25em;
        font-size: 0.8em;
      }
    }
  `,
})
export class PairingBoard {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  /** Set once the question is closed, and so are the counts. */
  readonly solution = input<Block>();
  readonly counts = input<Record<string, number>>();
  readonly total = input.required<number>();

  private readonly board = viewChild.required<ElementRef<HTMLElement>>('board');

  protected readonly left = computed(() => items(this.definition(), 'left'));
  protected readonly right = computed(() => items(this.definition(), 'right'));
  /** In the order of the left list, which stands still when the question closes. */
  protected readonly pairs = computed(() => {
    const solution = solutionPairs(this.solution());
    if (!solution) {
      return null;
    }
    const texts = new Map(this.right().map(({ id, text }) => [id, text]));
    return this.left().map(({ id, text }) => ({
      id,
      left: text,
      right: texts.get(solution[id]) ?? '',
      count: this.counts()?.[id] ?? 0,
    }));
  });

  constructor() {
    const language = inject(TranslateService).currentLang;
    const fit = () => this.fit();
    afterRenderEffect(() => {
      this.left();
      this.right();
      this.pairs();
      language();
      fit();
    });
    addEventListener('resize', fit);
    inject(DestroyRef).onDestroy(() => removeEventListener('resize', fit));
    // A font that arrives later changes what fits.
    void document.fonts?.ready.then(fit);
  }

  /** The first step at which the screen does not scroll, or the smallest. */
  private fit(): void {
    const board = this.board().nativeElement;
    const screen = board.closest('main');
    if (!screen) {
      return;
    }
    for (let step = 0; step <= STEPS; step++) {
      board.dataset['fit'] = String(step);
      if (screen.scrollHeight <= screen.clientHeight) {
        return;
      }
    }
  }
}
