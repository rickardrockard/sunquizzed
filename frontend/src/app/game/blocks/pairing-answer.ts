import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { Block } from '../game-state';
import { Paired, arranged, items, pairing } from './pairing';

/** How far a pointer moves before a press is a drag. */
const SLOP = 8;
/** How far outside the rows a drop still counts, for the nearest of them. */
const NEAR = 48;
/** How near the top or the bottom of what scrolls a drag scrolls it. */
const EDGE = 64;

/** The rows as they stand are already an answer: the button can send them at once. */
export function pairingSubmit(definition: Block, draft: unknown) {
  return {
    key: 'answer.send',
    count: 0,
    ready: true,
    describedBy: 'pairing-how',
    answer: pairing(definition, arranged(definition, draft)),
  };
}

interface Drag {
  pointer: number;
  row: number;
  item: HTMLElement;
  /** Where the pointer went down, and is. */
  x: number;
  y: number;
  at: { x: number; y: number };
  moved: boolean;
  scroller: HTMLElement | null;
  /** How far that was scrolled, and could be, before the drag made its content longer. */
  top: number;
  room: number;
}

/**
 * A pairing question on the player's screen (ADR 0019): the left list stands still, and the right
 * one is put in order by dragging one item onto another, or by pressing both, which swaps them.
 */
@Component({
  selector: 'app-pairing-answer',
  imports: [Icon, TranslatePipe],
  template: `
    <p class="small" id="pairing-how" [class.unseen]="sent()">{{ 'pairing.how' | translate }}</p>
    <ul #list class="rows">
      @for (row of rows(); track row.left.id) {
        <li [class.target]="over() === $index">
          <span class="left verbatim" [id]="'pairing-left-' + $index">{{ row.left.text }}</span>
          <span class="visually-hidden">&ngsp;{{ 'board.goesWith' | translate }}&ngsp;</span>
          <button
            type="button"
            class="item"
            [class.picked]="picked() === $index"
            [class.fixed]="locked()"
            [attr.aria-pressed]="picked() === $index"
            [attr.aria-disabled]="locked()"
            [attr.aria-describedby]="'pairing-left-' + $index"
            (pointerdown)="down($event, $index)"
            (pointermove)="move($event)"
            (pointerup)="up($event)"
            (pointercancel)="drop()"
            (lostpointercapture)="drop()"
            (contextmenu)="$event.preventDefault()"
            (click)="press($index, $event)"
          >
            @if (!locked()) {
              <app-icon [name]="picked() === $index ? 'check' : 'grip'" />
            }
            <span class="verbatim text">{{ row.right.text }}</span>
          </button>
        </li>
      }
    </ul>
    <p class="center soft small" [class.unseen]="sent()">{{ 'answer.final' | translate }}</p>
    <p class="visually-hidden" role="status">{{ said() }}</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    /* All rows as high as the highest: a swap moves nothing but the two texts. */
    .rows {
      display: grid;
      grid-auto-rows: 1fr;
      row-gap: var(--space-2);
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      column-gap: var(--space-2);
    }
    .left,
    .item {
      display: flex;
      align-items: center;
      gap: min(var(--space-2), 2vw);
      min-width: 0;
      min-height: 3.5rem;
      padding: var(--space-2) min(var(--space-3), 2.5vw);
      border: var(--border-width-strong) solid transparent;
      border-radius: var(--radius-medium);
      line-height: var(--line-tight);
      hyphens: auto;
    }
    .left {
      background: var(--color-sunken);
    }
    .item {
      border-color: var(--color-edge);
      background: var(--color-surface);
      box-shadow: var(--shadow-card);
      color: var(--color-ink);
      font: inherit;
      line-height: var(--line-tight);
      text-align: start;
      cursor: grab;
      /* A finger on it drags it; the page is scrolled by all else. */
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      -webkit-touch-callout: none;
    }
    .text {
      min-width: 0;
    }
    .item app-icon {
      color: var(--color-ink-soft);
    }
    .item.picked {
      border-color: var(--color-accent);
      outline: var(--border-width-strong) solid var(--color-accent);
      background: var(--color-accent-wash);
    }
    .item.picked app-icon {
      color: var(--color-accent);
    }
    .item.fixed {
      border-style: dashed;
      box-shadow: none;
      cursor: default;
      touch-action: auto;
    }
    .item.dragged {
      position: relative;
      z-index: 1;
      box-shadow: var(--shadow-raised);
      cursor: grabbing;
    }
    /* Where a dragged item would land. */
    .target .left {
      border-color: var(--color-accent);
      border-style: dashed;
    }
    .target .item:not(.dragged) {
      border-color: var(--color-accent);
      border-style: dashed;
      background: var(--color-accent-wash);
    }
    @media (max-width: 30rem) {
      .rows {
        font-size: var(--text-small);
      }
    }
    @media (min-width: 48rem) and (min-height: 48rem) {
      .rows {
        font-size: var(--text-large);
      }
      .left,
      .item {
        min-height: 4.5rem;
        padding-inline: var(--space-4);
      }
    }
    /* A large screen with nothing else to fill it: the rows are taller, and easier to hit. */
    @media (min-width: 64rem) and (min-height: 65rem) {
      :host-context(main:not(.pictured)) li > * {
        min-height: 5.75rem;
      }
    }
  `,
  host: { '(document:keydown.escape)': 'escape()' },
})
export class PairingAnswer {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly locked = input.required<boolean>();
  readonly sent = input.required<boolean>();
  readonly answer = input.required<unknown>();
  readonly choose = input.required<(draft: Paired) => void>();
  readonly send = input.required<(answer: Paired) => void>();

  private readonly translate = inject(TranslateService);
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly order = computed(() => arranged(this.definition(), this.answer()));
  protected readonly rows = computed(() => {
    const right = new Map(items(this.definition(), 'right').map((item) => [item.id, item]));
    const order = this.order();
    return items(this.definition(), 'left').map((left, row) => ({
      left,
      right: right.get(order[row])!,
    }));
  });
  /** The row of the item that was pressed, to be swapped with the next one pressed. */
  protected readonly picked = signal<number | null>(null);
  /** The row that a dragged item is over. */
  protected readonly over = signal<number | null>(null);
  /** The latest swap, for a screen reader. */
  protected readonly said = signal('');
  private drag: Drag | null = null;
  /** Whether a drag has just ended: the click that may follow it is no press. */
  private dragged = false;
  private frame = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.drop());
  }

  protected press(row: number, event: MouseEvent): void {
    // A click from a keyboard has no count, and is never the end of a drag.
    if (this.dragged && event.detail > 0) {
      this.dragged = false;
      return;
    }
    if (this.locked()) {
      return;
    }
    const picked = this.picked();
    this.picked.set(picked === null ? row : null);
    if (picked !== null && picked !== row) {
      this.swap(picked, row);
    }
  }

  protected escape(): void {
    this.drop();
    this.picked.set(null);
  }

  protected down(event: PointerEvent, row: number): void {
    this.dragged = false;
    if (this.drag || this.locked() || event.button !== 0) {
      return;
    }
    const item = event.currentTarget as HTMLElement;
    const scroller = item.closest<HTMLElement>('.scroll');
    this.drag = {
      pointer: event.pointerId,
      row,
      item,
      x: event.clientX,
      y: event.clientY,
      at: { x: event.clientX, y: event.clientY },
      moved: false,
      scroller,
      top: scroller?.scrollTop ?? 0,
      room: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
    };
    // A mouse that leaves the item before it counts as a drag is still followed.
    item.setPointerCapture?.(event.pointerId);
  }

  protected move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    drag.at = { x: event.clientX, y: event.clientY };
    if (!drag.moved && Math.hypot(drag.at.x - drag.x, drag.at.y - drag.y) > SLOP) {
      drag.moved = true;
      drag.item.classList.add('dragged');
      this.picked.set(null);
      this.tick();
    }
  }

  protected up(event: PointerEvent): void {
    // A quick release may come before any move has said where it is.
    this.move(event);
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    // Looked up now, and not in the latest frame, which may be older than the release.
    const target = drag.moved ? this.rowAt(event.clientX, event.clientY) : null;
    this.dragged = drag.moved;
    this.drop();
    if (target !== null && target !== drag.row && !this.locked()) {
      this.swap(drag.row, target);
    }
  }

  /** Lets go of what is dragged, which goes back to its place. */
  protected drop(): void {
    cancelAnimationFrame(this.frame);
    if (this.drag) {
      this.drag.item.classList.remove('dragged');
      this.drag.item.style.transform = '';
      this.drag = null;
      this.over.set(null);
    }
  }

  /** Each frame of a drag: scrolls at the edges, and moves the item along. */
  private readonly tick = () => {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    if (this.locked()) {
      this.drop();
      return;
    }
    const { x, y } = drag.at;
    let scrolled = 0;
    if (drag.scroller) {
      const view = drag.scroller.getBoundingClientRect();
      const above = view.top + EDGE - y;
      const below = y - (view.bottom - EDGE);
      if (above > 0) {
        drag.scroller.scrollTop -= Math.min(above, EDGE) / 6;
      } else if (below > 0) {
        const top = drag.scroller.scrollTop + Math.min(below, EDGE) / 6;
        drag.scroller.scrollTop = Math.min(drag.room, top);
      }
      scrolled = drag.scroller.scrollTop - drag.top;
    }
    // Within the rows, so that it never makes the page wider or longer.
    const rows = this.list().nativeElement.getBoundingClientRect();
    const box = drag.item.parentElement!.getBoundingClientRect();
    const dx = Math.max(rows.left - box.right + box.width / 2, Math.min(x - drag.x, 0));
    const dy = Math.max(
      rows.top - box.top,
      Math.min(y - drag.y + scrolled, rows.bottom - box.bottom),
    );
    drag.item.style.transform = `translate(${dx}px, ${dy}px)`;
    const over = this.rowAt(x, y);
    this.over.set(over === drag.row ? null : over);
    this.frame = requestAnimationFrame(this.tick);
  };

  /**
   * The row nearest to a point over the rows or close to them, on either side of them: a drop on the
   * left item counts too, as does one between two rows.
   */
  private rowAt(x: number, y: number): number | null {
    const list = this.list().nativeElement;
    const all = list.getBoundingClientRect();
    if (
      x < all.left - NEAR ||
      x > all.right + NEAR ||
      y < all.top - NEAR ||
      y > all.bottom + NEAR
    ) {
      return null;
    }
    const away = Array.from(list.children, (row) => {
      const box = row.getBoundingClientRect();
      return Math.max(box.top - y, y - box.bottom, 0);
    });
    return away.indexOf(Math.min(...away));
  }

  private swap(one: number, other: number): void {
    const order = [...this.order()];
    [order[one], order[other]] = [order[other], order[one]];
    this.choose()(pairing(this.definition(), order));
    const [a, b] = [this.rows()[one], this.rows()[other]];
    this.said.set(
      this.translate.instant('pairing.swapped', {
        left: a.left.text,
        right: b.right.text,
        otherLeft: b.left.text,
        otherRight: a.right.text,
      }),
    );
  }
}
