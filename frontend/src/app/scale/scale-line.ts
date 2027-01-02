import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { distance, measured, ranks, ruler, spread, written } from './ruler';
import { Places, ScaleBlock, ScaleClosed, ScaleRule, ScaleThing } from './scale';
import { useScaleTexts } from './texts';
import { ThingName, pictureName } from './thing-name';

interface Drag {
  id: string;
  pointer: number;
  x: number;
  y: number;
  /** Has moved far enough to be a drag and not a press. */
  moving: boolean;
  before: number | undefined;
}

/**
 * A scale standing upright, with the names beside it: a player's phone, and the history. Things are
 * placed by a press on the line, by dragging, by minus and plus, or with the arrow keys. Once
 * closed, it shows where the player's own are and where the right ones are. It is never squeezed:
 * the page around it scrolls, with the thing to place staying at its top.
 */
@Component({
  selector: 'app-scale-line',
  imports: [Icon, ThingName, TranslatePipe],
  templateUrl: './scale-line.html',
  styleUrl: './scale-line.css',
  host: { '[class.closed]': '!!closed()', '(window:resize)': 'measure()' },
})
export class ScaleLine {
  readonly scale = input.required<ScaleBlock>();
  readonly rule = input.required<ScaleRule>();
  readonly things = input.required<ScaleThing[]>();
  /** As filled in or sent. */
  readonly places = input<Places | null>(null);
  /** Nothing more can be moved. */
  readonly locked = input(false);
  readonly closed = input<ScaleClosed>();
  /** Things that were right from before, which stay where they are. */
  readonly fixed = input<string[]>([]);
  /** All places, after each move. */
  readonly moved = output<Places>();

  private readonly translate = inject(TranslateService);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly line = viewChild.required<ElementRef<HTMLElement>>('line');

  private readonly current = linkedSignal<Places>(() => this.places() ?? {});
  /** The thing that the next press on the line places; without one, the first not placed. */
  private readonly picked = signal<string | null>(null);
  /** The one that minus and plus move. */
  private readonly last = signal<string | null>(null);
  private readonly skipped = signal(0);
  /** The least height of the line, by the window, and the size of the text, in pixels. */
  private readonly room = signal(0);
  private width = -1;
  private readonly em = signal(16);
  protected readonly said = signal('');
  private drag: Drag | null = null;
  /** Where a finger or button went down on the line: not a press if it moves, as to scroll. */
  private tapped: { pointer: number; x: number; y: number } | null = null;

  protected readonly ruler = computed(() => ruler(this.scale()));
  private readonly language = computed(() => this.translate.currentLang() ?? 'en');

  private readonly unplaced = computed(() =>
    this.things().filter((thing) => this.current()[thing.id] === undefined),
  );
  protected readonly left = computed(() => this.unplaced().length);
  /** While the question is read, there is nothing to take yet. */
  protected readonly reading = computed(() => this.things().some((thing) => thing.hidden));
  protected readonly held = computed(() => {
    const unplaced = this.unplaced();
    const picked = this.things().find((thing) => thing.id === this.picked());
    return this.reading() ? null : (picked ?? unplaced[this.skipped() % unplaced.length] ?? null);
  });
  protected readonly fine = computed(() => {
    const id = this.last();
    const thing = this.things().find((each) => each.id === id);
    const value = id === null ? undefined : this.current()[id];
    return thing && value !== undefined && !this.closed()
      ? { thing, value, text: this.text(value) }
      : null;
  });

  /** The layout: how high the line is and where each label is, in pixels. */
  protected readonly layout = computed(() => {
    const em = this.em();
    const gap = em * (this.closed() ? 5.5 : 3.25);
    const pad = gap / 2;
    // By the number of all things, so that placing one does not change the height.
    const height = Math.max(this.room(), this.things().length * gap);
    const y = (value: number) => pad + this.ruler().position(value) * (height - gap);
    const ticks = this.ruler().ticks.map((value) => ({
      y: y(value),
      text: written(value, this.language(), this.scale()),
    }));
    const longest = Math.max(0, ...ticks.map((tick) => tick.text.length));
    const axis = this.ruler().words ? em * 1.5 : em * (0.55 * longest + 1.25);
    return { height, gap, pad, ticks, axis, y };
  });

  protected readonly marks = computed(() => {
    const closed = this.closed();
    const things = this.things();
    const current = this.current();
    const { y, gap, pad, height } = this.layout();
    const words = this.ruler().words;
    const order = this.rule() === 'order';
    const { falling } = this.ruler();
    const rights = closed && order ? ranks(closed.values, falling) : {};
    const yours = closed && order ? ranks(current, falling) : {};
    const list = things.flatMap((thing, index) => {
      const value = current[thing.id];
      // Where the label belongs: at what is right, where that is a value of the scale.
      let at = value;
      if (closed) {
        at = words
          ? (value ?? (rights[thing.id] - 1) / Math.max(1, things.length - 1))
          : closed.values[thing.id];
      }
      if (at === undefined) {
        return [];
      }
      const share = closed?.shares?.[thing.id];
      const exact = !!closed && !order && value === closed.values[thing.id];
      return [
        {
          thing,
          number: index + 1,
          value,
          text: value === undefined ? '' : this.text(value),
          anchor: y(at),
          yours: value === undefined ? null : y(value),
          right: closed && !words ? y(closed.values[thing.id]) : null,
          rightText: closed && !words ? this.text(closed.values[thing.id]) : '',
          off:
            closed && !order && value !== undefined && !exact
              ? this.off(value, closed.values[thing.id])
              : null,
          exact,
          good: share === undefined ? (exact ? true : null) : share > 0,
          points: closed?.points?.[thing.id] || undefined,
          done: !closed && this.fixed().includes(thing.id),
          rank: rights[thing.id],
          yourRank: yours[thing.id],
          label: 0,
        },
      ];
    });
    const sorted = [...list].sort((a, b) => a.anchor - b.anchor || a.number - b.number);
    const labels = spread(
      sorted.map((mark) => mark.anchor),
      gap,
      pad,
      height - pad,
    );
    sorted.forEach((mark, index) => (mark.label = labels[index]));
    // In the order of the things, so that no element moves in the page while it is dragged.
    return list;
  });

  protected readonly pickedMark = computed(() =>
    this.closed() ? this.marks().find((mark) => mark.thing.id === this.picked()) : undefined,
  );

  constructor() {
    useScaleTexts();
    afterNextRender(() => this.measure());
    inject(DestroyRef).onDestroy(() => (this.drag = null));
  }

  protected measure(): void {
    const em = parseFloat(getComputedStyle(this.host).fontSize) || 16;
    this.em.set(em);
    // Not for a window that only gets lower, as when a phone's address bar comes back: the line
    // must not change under a finger.
    if (innerWidth !== this.width) {
      this.width = innerWidth;
      this.room.set(Math.max(16 * em, Math.min(innerHeight / 2, 36 * em)));
    }
  }

  /** The box that scrolls around the scale. */
  private scroller(): Element | null {
    let box = this.host.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
      box = box.parentElement;
    }
    return box;
  }

  private text(value: number): string {
    return this.ruler().words
      ? this.translate.instant('scale.share', {
          percent: Math.round(value * 100),
          low: this.scale().low,
          high: this.scale().high,
        })
      : measured(value, this.language(), this.scale());
  }

  /** How far off, with the years named: between two of them there is a number of years. */
  private off(placed: number, right: number) {
    const scale = this.scale();
    const distanceText = distance(placed, right, this.language(), scale);
    const years = scale.years && !scale.unit;
    const one = Math.abs(placed - right) === 1;
    const key = !years ? 'scale.off' : one ? 'scale.offYear' : 'scale.offYears';
    return { key, distance: distanceText };
  }

  protected number(thing: ScaleThing): number {
    return this.things().indexOf(thing) + 1;
  }

  private nameOf(thing: ScaleThing): string {
    if (thing.text) {
      return thing.text;
    }
    const picture = this.picture(thing);
    return this.translate.instant(picture.key, picture);
  }

  protected picture(thing: ScaleThing) {
    return pictureName(thing, this.number(thing), this.language());
  }

  private set(id: string, value: number | undefined): void {
    if (this.locked() || this.closed() || this.fixed().includes(id)) {
      return;
    }
    if (this.current()[id] === value) {
      return;
    }
    const places = { ...this.current() };
    if (value === undefined) {
      delete places[id];
    } else {
      places[id] = value;
    }
    this.current.set(places);
    this.moved.emit(places);
  }

  private say(id: string): void {
    const thing = this.things().find((each) => each.id === id);
    const value = this.current()[id];
    if (thing && value !== undefined) {
      this.said.set(
        this.translate.instant('scale.said', {
          name: this.nameOf(thing),
          value: this.text(value),
        }),
      );
    }
  }

  protected another(): void {
    this.picked.set(null);
    this.skipped.update((count) => count + 1);
  }

  /** A press on a thing takes it up, or puts it down again. */
  private pick(id: string): void {
    // Once closed, a press shows how far the right place is from one's own.
    if ((this.locked() && !this.closed()) || this.stays(id)) {
      return;
    }
    this.picked.update((picked) => (picked === id ? null : id));
    this.last.set(id);
  }

  private stays(id: string): boolean {
    return !this.closed() && this.fixed().includes(id);
  }

  /** From the keyboard or a screen reader, which click without a pointer. */
  protected click(event: MouseEvent, id: string): void {
    if (event.detail === 0) {
      this.pick(id);
    }
  }

  private positionOf(clientY: number): number {
    const { gap, pad, height } = this.layout();
    const line = this.line().nativeElement;
    const box = line.getBoundingClientRect();
    // The studio's preview is scaled down.
    const scale = box.height / line.offsetHeight || 1;
    return ((clientY - box.top) / scale - pad) / (height - gap);
  }

  protected touch(event: PointerEvent): void {
    const onThing = (event.target as Element).closest('[data-thing]');
    this.tapped =
      event.button || onThing
        ? null
        : { pointer: event.pointerId, x: event.clientX, y: event.clientY };
  }

  /** A press on the line: the finger has not moved, and the browser has not taken it to scroll. */
  protected press(event: PointerEvent): void {
    const from = this.tapped;
    this.tapped = null;
    const thing = this.held();
    if (
      !thing ||
      !from ||
      from.pointer !== event.pointerId ||
      Math.hypot(event.clientX - from.x, event.clientY - from.y) >= 8
    ) {
      return;
    }
    this.set(thing.id, this.ruler().at(this.positionOf(event.clientY)));
    this.picked.set(null);
    this.last.set(thing.id);
    this.say(thing.id);
  }

  protected nudge(steps: number): void {
    const fine = this.fine();
    if (fine) {
      this.set(fine.thing.id, this.ruler().step(fine.value, steps));
      this.say(fine.thing.id);
    }
  }

  protected key(event: KeyboardEvent, id: string): void {
    const ruler = this.ruler();
    const value = this.current()[id];
    const sign = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    let next: number;
    if (event.key === 'Home' || event.key === 'End') {
      next = event.key === 'Home' ? ruler.first : ruler.last;
    } else if (sign) {
      if (value === undefined) {
        next = ruler.at(0.5);
      } else if (event.shiftKey) {
        next = ruler.at(ruler.position(value) + sign * 0.05);
      } else {
        next = ruler.step(value, sign);
      }
    } else {
      return;
    }
    if (this.locked() || this.closed() || this.stays(id)) {
      return;
    }
    event.preventDefault();
    const thing = event.currentTarget as HTMLElement;
    // Once it has its new place.
    setTimeout(() => thing.scrollIntoView?.({ block: 'nearest' }));
    this.set(id, next);
    this.last.set(id);
    this.picked.set(null);
    this.say(id);
  }

  protected down(event: PointerEvent, id: string): void {
    if (event.button || (this.locked() && !this.closed()) || this.stays(id)) {
      return;
    }
    this.drag = {
      id,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moving: false,
      before: this.current()[id],
    };
    // A mouse that leaves the thing before it counts as a drag is still followed.
    try {
      (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    } catch {
      // A pointer that is gone already: it moves nothing.
    }
  }

  /** A finger that drags a thing does not also scroll, or set a scroll going. */
  protected hold(event: Event): void {
    if (this.drag && !this.closed()) {
      event.preventDefault();
    }
  }

  protected move(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    if (!drag.moving) {
      // Once closed nothing is dragged, and a finger that moves scrolls.
      if (this.closed() || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) {
        return;
      }
      drag.moving = true;
      this.picked.set(drag.id);
    }
    // Where the line is seen: under what stays at the top.
    const top = this.host.querySelector('.panel')!.getBoundingClientRect().bottom;
    const scroller = this.scroller();
    const bottom = scroller?.getBoundingClientRect().bottom ?? innerHeight;
    const placed = this.current()[drag.id] !== undefined;
    // Held near an edge, the page scrolls on.
    if (event.clientY > bottom - 24) {
      scroller?.scrollBy?.(0, 12);
    } else if (event.clientY < top + 24 && placed) {
      scroller?.scrollBy?.(0, -12);
    }
    // Not yet over the line, a thing that was not placed stays so.
    if (event.clientY >= top || placed) {
      this.set(drag.id, this.ruler().at(this.positionOf(event.clientY)));
    }
  }

  protected up(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    this.drag = null;
    if (!drag.moving) {
      const moved = Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 8;
      if (event.type === 'pointerup' && !moved) {
        this.pick(drag.id);
      }
      return;
    }
    if (event.type === 'pointercancel') {
      this.set(drag.id, drag.before);
    } else {
      this.last.set(drag.id);
      this.say(drag.id);
    }
    this.picked.set(null);
  }
}
