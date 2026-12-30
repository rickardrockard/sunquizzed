import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { sizeWatcher } from '../ui/resize';
import { Points } from './format';
import { Standing } from './game-state';
import { Medal, hasMedal } from './medal';

/**
 * Everyone by points, in a box that scrolls when they do not all fit where it is put. It then
 * says that there are more, and shades the side where they are.
 */
@Component({
  selector: 'app-standings',
  imports: [Icon, Medal, Points, TranslatePipe],
  template: `
    <div class="frame" [class.above]="above()" [class.below]="below()">
      <!-- The class "roll" is what the host's keys scroll. -->
      <div
        #box
        class="roll"
        role="region"
        [attr.aria-label]="'game.board' | translate"
        [attr.tabindex]="more() ? 0 : null"
        (scroll)="measure()"
        (pointerdown)="touch()"
        (wheel)="touch()"
        (keydown)="touch()"
      >
        <ol #list [class.gains]="gains()">
          @for (row of rows(); track row.nickname) {
            <li [class.own]="row.nickname === own()">
              <span class="rank">
                @if (row.medal) {
                  <app-medal [rank]="row.rank" />
                } @else {
                  <!-- No place without points; the column stays. -->
                  <span class="number">{{ row.points > 0 ? (row.rank | points) : '' }}</span>
                }
              </span>
              <span class="name">
                <span class="strong verbatim">{{ row.nickname }}</span>
                @if (row.nickname === own()) {
                  &ngsp;<span class="you">{{ 'game.you' | translate }}</span>
                }
              </span>
              @if (gains()) {
                <span class="bar" aria-hidden="true"
                  ><span [style.width.%]="row.share"></span
                ></span>
                <span class="gain soft">
                  <span class="visually-hidden">{{ 'host.latest' | translate }} </span>+{{
                    row.gained | points
                  }}
                </span>
              }
              <span class="number total">{{ row.points | points }}</span>
            </li>
          }
        </ol>
      </div>
    </div>
    @if (more()) {
      <p class="soft hint">
        <app-icon name="down" />{{ 'game.scrollForAll' | translate: { count: standings().length } }}
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      width: min(100%, 62em);
      min-height: 0;
      margin-inline: auto;
    }
    .frame {
      position: relative;
      display: flex;
      flex: 0 1 auto;
      flex-direction: column;
      min-height: 0;
    }
    /* Over the edge behind which there is more; presses go through. */
    .frame::before,
    .frame::after {
      position: absolute;
      inset-inline: 0;
      z-index: 1;
      height: 2.5rem;
      pointer-events: none;
    }
    .frame.above::before {
      content: '';
      top: 0;
      background: linear-gradient(var(--color-paper), transparent);
      border-top: var(--border-width-strong) solid var(--color-edge);
    }
    .frame.below::after {
      content: '';
      bottom: 0;
      background: linear-gradient(transparent, var(--color-paper));
      border-bottom: var(--border-width-strong) solid var(--color-edge);
    }
    .roll {
      /* Where a row is in it is measured from here. */
      position: relative;
      min-height: 0;
      overflow-y: auto;
      /* The browser would follow a row to its new place, when a ruling changes the order. */
      overflow-anchor: none;
      padding: 2px;
    }
    .roll:focus-visible {
      outline-offset: -3px;
    }
    ol {
      display: flex;
      flex-direction: column;
      gap: 1.2vh;
    }
    li {
      display: grid;
      grid-template-columns: 2em minmax(0, 1fr) auto;
      gap: 0.75em;
      align-items: center;
      padding: 1.2vh 1em;
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
    }
    .gains li {
      grid-template-columns: 2em minmax(0, 12em) minmax(0, 1fr) 4em 4.5em;
    }
    /* Told apart by the word as well as by the edge, which takes no room of its own. */
    li.own {
      border-color: var(--color-accent);
      outline: var(--border-width-strong) solid var(--color-accent);
      outline-offset: -3px;
      background: var(--color-accent-wash);
    }
    .rank {
      display: flex;
      justify-content: center;
      font-size: 1.25em;
    }
    .you {
      margin-inline-start: 0.5em;
      padding-inline: 0.5em;
      border: var(--border-width) solid var(--color-accent);
      border-radius: var(--radius-pill);
      font-size: var(--text-small);
      font-weight: var(--font-weight-strong);
      white-space: nowrap;
    }
    .total {
      font-size: 1.25em;
      text-align: end;
      white-space: nowrap;
    }
    .gain {
      text-align: end;
      white-space: nowrap;
    }
    .bar {
      height: 0.625rem;
      border-radius: var(--radius-pill);
      background: var(--color-sunken);
    }
    .bar span {
      display: block;
      height: 100%;
      border-radius: var(--radius-pill);
      background: var(--color-accent);
    }
    .hint {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
      text-align: center;
    }
    @media (max-width: 50rem) {
      li,
      .gains li {
        grid-template-columns: 2em minmax(0, 1fr) auto;
        gap: 0.5em;
        padding-inline: 0.5em;
      }
      .bar,
      .gain {
        display: none;
      }
    }
  `,
})
export class Standings {
  readonly standings = input.required<Standing[]>();
  /** The nickname of the player whose screen this is. */
  readonly own = input<string>();
  /** With what the latest question gave, as between two questions. */
  readonly gains = input(false);

  protected readonly rows = computed(() => {
    const all = this.standings();
    const top = Math.max(1, ...all.map((standing) => standing.points));
    return all.map((standing) => ({
      ...standing,
      medal: hasMedal(standing),
      share: (standing.points / top) * 100,
    }));
  });
  protected readonly more = signal(false);
  protected readonly above = signal(false);
  protected readonly below = signal(false);

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  /** The player has taken hold of the list: from then on it moves only as they move it. */
  private touched = false;

  constructor() {
    const watch = sizeWatcher(() => this.settle());
    let watching = false;
    afterRenderEffect(() => {
      this.rows();
      this.more();
      if (!watching) {
        watching = true;
        watch(this.box().nativeElement, this.list().nativeElement);
      }
      this.settle();
    });
  }

  protected touch(): void {
    this.touched = true;
  }

  protected measure(): void {
    const box = this.box().nativeElement;
    const hidden = box.scrollHeight - box.clientHeight;
    this.more.set(hidden > 1);
    this.above.set(box.scrollTop > 1);
    this.below.set(box.scrollTop < hidden - 1);
  }

  /** The player's own row in the middle, until they take hold of the list. */
  private settle(): void {
    const box = this.box().nativeElement;
    const own = box.querySelector<HTMLElement>('li.own');
    if (own && !this.touched) {
      box.scrollTop = own.offsetTop - (box.clientHeight - own.offsetHeight) / 2;
    }
    this.measure();
  }
}
