import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { countryName } from '../game/media/country-name';
import { isFlag, mediaUrl } from '../game/media/media';
import { MediaImage } from '../game/media/media-image';
import { DesignBlock } from '../game/design/design';
import { Points } from '../game/format';
import { Icon } from '../ui/icon';
import { afterDrag } from './click-after-drag';
import { useDragTexts } from './texts';

/** How far a pointer moves before a press is a drag. */
const SLOP = 8;
/** How near the top or the bottom of what scrolls a drag scrolls it. */
const EDGE = 64;
/** The click that a browser sends for the press that a drag began with comes within this. */
const SWALLOW = 60;

/** A place for things: a block, which takes one (pairs), or an area, which takes any number. */
export interface Goal {
  id: string;
  /** What names it. */
  blocks: DesignBlock[];
}

/** Which place each thing is in, by the ids of both. It is the ask's part of an answer. */
export type Placing = Record<string, string>;

interface Drag {
  pointer: number;
  thing: string;
  chip: HTMLElement;
  /** Where the pointer went down, and is. */
  x: number;
  y: number;
  at: { x: number; y: number };
  ghost: HTMLElement | null;
  scroller: Element | null;
}

/** What scrolls the chip out of sight: the box around it that has more than it shows, or the page. */
function scrollerAround(chip: HTMLElement): Element | null {
  for (let box = chip.parentElement; box; box = box.parentElement) {
    if (
      box.scrollHeight > box.clientHeight &&
      /auto|scroll/.test(getComputedStyle(box).overflowY)
    ) {
      return box;
    }
  }
  return document.scrollingElement;
}

/**
 * A `drag` ask: things to put in places, by dragging, by pressing the thing and then the place, or
 * with the keyboard. It is controlled: `value` says where the things are, and `changed` what a
 * player wants. Once `solution` is there it shows what was right. See "Dragging" in
 * docs/contracts/studio.md.
 */
@Component({
  selector: 'app-drag-board',
  imports: [Icon, MediaImage, NgTemplateOutlet, Points, TranslatePipe],
  templateUrl: './drag-board.html',
  styleUrls: ['./drag-board.css', './drag-board-stage.css'],
  host: {
    '[class.stage]': "screen() === 'stage'",
    '[class.flags]': 'flagged()',
    '[class.many]': "kind() === 'pairs' && goals().length > 6",
    '(pointerdown)': 'down($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'up($event)',
    '(pointercancel)': 'release()',
    '(lostpointercapture)': 'release()',
    '(contextmenu)': 'drag && $event.preventDefault()',
    '(document:keydown.escape)': 'escape()',
  },
})
export class DragBoard {
  readonly kind = input.required<'pairs' | 'sort'>();
  /** In the order of the server, which says nothing of what is right. */
  readonly things = input.required<DesignBlock[]>();
  readonly goals = input.required<Goal[]>();
  readonly screen = input<'stage' | 'phone'>('phone');
  readonly value = input<Placing>({});
  /** Sent or closed: nothing can be moved. */
  readonly locked = input(false);
  /** Things that were right from before, which stay where they are. */
  readonly fixed = input<string[]>([]);
  /** Those of `fixed` that were answered now: where each belongs, or null while asked for. */
  readonly judged = input<Record<string, { place: string; share: number } | null>>({});
  /** Once closed. */
  readonly solution = input<Placing>();
  /** The share that each thing gave this player, 0-1; what was missed is left out. */
  readonly shares = input<Record<string, number>>();
  readonly maxPoints = input(1);
  readonly minus = input<{ wrong?: number; missed?: number }>({});
  /** On the big screen once closed: how many put each thing right, and of how many. */
  readonly counts = input<Record<string, number>>();
  readonly total = input(0);

  readonly changed = output<Placing>();

  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly changes = inject(ChangeDetectorRef);

  /** The thing that was pressed, to be put where the next press is. */
  protected readonly held = signal<string | null>(null);
  /** The thing being dragged, and the place under it. */
  protected readonly lifted = signal<string | null>(null);
  protected readonly over = signal<string | null>(null);
  /** The latest move, for a screen reader. */
  protected readonly said = signal('');
  protected drag: Drag | null = null;
  private dropped = -Infinity;
  private frame = 0;
  private forget: (() => void) | null = null;

  protected readonly interactive = computed(() => this.screen() === 'phone' && !this.solution());
  /** On a phone each pair's place is beside what names it. */
  protected readonly beside = computed(() => this.kind() === 'pairs' && this.screen() === 'phone');
  protected readonly columns = computed(() => {
    const count = this.goals().length;
    if (this.screen() === 'stage') {
      return count <= 4 ? count : Math.min(4, Math.ceil(count / 2));
    }
    return this.kind() === 'pairs' ? 1 : count <= 3 ? count : 2;
  });

  private readonly pictures = computed(() =>
    [...this.things(), ...this.goals().flatMap((goal) => goal.blocks)]
      .filter((block) => block.block === 'media')
      .map((block) => block.id),
  );

  /** Whether any thing or place holds a flag. */
  protected readonly flagged = computed(() =>
    [...this.things(), ...this.goals().flatMap((goal) => goal.blocks)].some(isFlag),
  );

  protected readonly chips = computed(() => {
    const value = this.value();
    const solution = this.solution();
    const shares = this.shares();
    return this.things().map((block) => {
      const given = value[block.id];
      const verdict = !solution
        ? null
        : given === undefined
          ? ('missed' as const)
          : given === solution[block.id]
            ? ('right' as const)
            : ('wrong' as const);
      const points =
        !shares || !verdict
          ? null
          : verdict === 'right'
            ? Math.floor((shares[block.id] ?? 0) * this.maxPoints())
            : // Not -0, which is written with its sign.
              0 - (this.minus()[verdict] ?? 0);
      const done = !solution && this.fixed().includes(block.id);
      const url = block.file ? mediaUrl(block.file) : null;
      const told = this.judged()[block.id];
      const country = this.countryOf(block);
      return { block, given, verdict, points, done, told, url, country, flag: isFlag(block) };
    });
  });

  /** Each place with what is in it: what the player put there, or once closed what belongs there. */
  protected readonly places = computed(() => {
    const solution = this.solution();
    const chips = this.chips();
    return this.goals().map((goal) => ({
      ...goal,
      // A pair's place that such a thing is in takes no other.
      full: this.kind() === 'pairs' && chips.some((chip) => chip.done && chip.given === goal.id),
      chips: chips.filter((chip) =>
        solution
          ? solution[chip.block.id] === goal.id
          : this.screen() === 'phone' && chip.given === goal.id,
      ),
    }));
  });

  constructor() {
    useDragTexts();
    inject(DestroyRef).onDestroy(() => {
      this.release();
      this.forget?.();
    });
    effect(() => {
      if (this.locked() || this.solution()) {
        untracked(() => {
          this.release();
          this.held.set(null);
        });
      }
    });
  }

  /** The name of a flag's country, once closed. */
  protected countryOf({ country }: DesignBlock): string {
    return country ? countryName(country, this.language() ?? 'en') : '';
  }

  /** A text, or "Picture 2": pictures have no words of their own. */
  protected nameOf(blocks: DesignBlock[]): string {
    return blocks
      .map((block) => {
        if (block.block !== 'media') {
          return block.text ?? '';
        }
        const number = this.pictures().indexOf(block.id) + 1;
        if (!isFlag(block)) {
          return this.translate.instant('drag.picture', { number });
        }
        const country = this.countryOf(block);
        return this.translate.instant(country ? 'drag.flagOf' : 'drag.flag', { number, country });
      })
      .join(', ');
  }

  protected placeName(id: string): string {
    return this.nameOf(this.goals().find((goal) => goal.id === id)?.blocks ?? []);
  }

  private free(): boolean {
    return this.interactive() && !this.locked();
  }

  protected pressThing(thing: string, event: MouseEvent): void {
    if (this.swallowed(event) || !this.free() || this.fixed().includes(thing)) {
      return;
    }
    const given = this.value()[thing];
    const held = this.held();
    if (given !== undefined) {
      // With another in hand, a press on a thing in a place is a press on the place.
      if (held && held !== thing && this.value()[held] === undefined) {
        this.put(held, given);
        return;
      }
      this.put(thing, null);
      this.held.set(thing);
      this.changes.detectChanges();
      this.host.nativeElement
        .querySelector<HTMLElement>(`.pool [data-thing="${thing}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    const picked = held === thing ? null : thing;
    this.held.set(picked);
    if (picked) {
      this.say('drag.picked', thing);
    }
  }

  protected pressGoal(goal: string, event: MouseEvent): void {
    const held = this.held();
    if (!this.swallowed(event) && this.free() && held) {
      this.put(held, goal);
    }
  }

  protected escape(): void {
    this.release();
    this.held.set(null);
  }

  private swallowed(event: MouseEvent): boolean {
    // A click from a keyboard, or one that was made here, has no count.
    return event.detail > 0 && performance.now() - this.dropped < SWALLOW;
  }

  private put(thing: string, goal: string | null): void {
    const fixed = this.fixed();
    if (fixed.includes(thing) || this.places().some((place) => place.full && place.id === goal)) {
      return;
    }
    const next = { ...this.value() };
    if (goal && this.kind() === 'pairs') {
      for (const other of Object.keys(next)) {
        if (next[other] === goal) {
          delete next[other];
        }
      }
    }
    if (goal) {
      next[thing] = goal;
    } else {
      delete next[thing];
    }
    this.held.set(null);
    this.changed.emit(next);
    this.say(goal ? 'drag.placed' : 'drag.back', thing, goal);
  }

  private say(key: string, thing: string, goal?: string | null): void {
    const block = this.things().find((each) => each.id === thing)!;
    this.said.set(
      this.translate.instant(key, {
        thing: this.nameOf([block]),
        place: goal ? this.placeName(goal) : '',
      }),
    );
  }

  protected down(event: PointerEvent): void {
    // A new press is not the one that the drag began with.
    this.dropped = -Infinity;
    const chip = (event.target as Element).closest<HTMLElement>('button[data-thing]');
    const fixed = this.fixed().includes(chip?.dataset['thing'] ?? '');
    if (this.drag || !chip || fixed || !this.free() || event.button !== 0) {
      return;
    }
    this.drag = {
      pointer: event.pointerId,
      thing: chip.dataset['thing']!,
      chip,
      x: event.clientX,
      y: event.clientY,
      at: { x: event.clientX, y: event.clientY },
      ghost: null,
      scroller: scrollerAround(chip),
    };
    // A mouse that leaves the chip before it counts as a drag is still followed.
    chip.setPointerCapture?.(event.pointerId);
  }

  protected move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    drag.at = { x: event.clientX, y: event.clientY };
    if (!drag.ghost && Math.hypot(drag.at.x - drag.x, drag.at.y - drag.y) > SLOP) {
      this.lift(drag);
    }
  }

  /** A copy of the chip follows the pointer, over all else, and the chip keeps its room. */
  private lift(drag: Drag): void {
    const box = drag.chip.getBoundingClientRect();
    const width = drag.chip.offsetWidth;
    const ghost = drag.chip.cloneNode(true) as HTMLElement;
    ghost.classList.add('flying');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.removeAttribute('data-thing');
    ghost.style.width = `${width}px`;
    ghost.style.fontSize = getComputedStyle(drag.chip).fontSize;
    // The studio's preview is scaled down.
    ghost.style.scale = `${box.width / width || 1}`;
    ghost.style.left = `${box.left - drag.x}px`;
    ghost.style.top = `${box.top - drag.y}px`;
    document.body.append(ghost);
    drag.ghost = ghost;
    this.held.set(null);
    this.lifted.set(drag.thing);
    this.tick();
  }

  /** Each frame of a drag: scrolls at the edges, and moves the copy along. */
  private readonly tick = () => {
    const drag = this.drag;
    if (!drag?.ghost) {
      return;
    }
    const { x, y } = drag.at;
    if (drag.scroller) {
      const page = drag.scroller === document.scrollingElement;
      const view = page ? null : drag.scroller.getBoundingClientRect();
      const above = (view?.top ?? 0) + EDGE - y;
      const below = y - ((view?.bottom ?? innerHeight) - EDGE);
      // Only towards the edge that the thing is being taken to: not where it was picked up.
      if (above > 0 && y < drag.y) {
        drag.scroller.scrollTop -= Math.min(above, EDGE) / 6;
      } else if (below > 0 && y > drag.y) {
        drag.scroller.scrollTop += Math.min(below, EDGE) / 6;
      }
    }
    drag.ghost.style.translate = `${x}px ${y}px`;
    this.over.set(this.under(x, y) || null);
    this.frame = requestAnimationFrame(this.tick);
  };

  /** The place at a point; '' for where the things wait, and null for neither. */
  private under(x: number, y: number): string | null {
    for (const element of document.elementsFromPoint(x, y)) {
      const drop = element.closest<HTMLElement>('[data-drop]');
      if (drop && this.host.nativeElement.contains(drop)) {
        return drop.dataset['drop']!;
      }
    }
    return null;
  }

  protected up(event: PointerEvent): void {
    // A quick release may come before any move has said where it is.
    this.move(event);
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    this.drag = null;
    cancelAnimationFrame(this.frame);
    if (!drag.ghost) {
      return;
    }
    this.dropped = performance.now();
    const target = this.under(event.clientX, event.clientY);
    // Later: a browser loses the next tap if what a finger holds is taken away first.
    setTimeout(() => {
      this.clear(drag);
      const given = this.value()[drag.thing];
      if (target !== null && this.free() && (target || undefined) !== given) {
        this.put(drag.thing, target || null);
      }
    });
    if (event.pointerType === 'touch') {
      this.forget?.();
      this.forget = afterDrag();
    }
  }

  /** Lets go of what is dragged, which stays where it was. */
  protected release(): void {
    const drag = this.drag;
    if (drag) {
      this.drag = null;
      cancelAnimationFrame(this.frame);
      this.clear(drag);
    }
  }

  private clear(drag: Drag): void {
    drag.ghost?.remove();
    this.lifted.set(null);
    this.over.set(null);
  }
}
