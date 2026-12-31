import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { MapBlock, MarkLook, Pin, Target, View, markId } from './map';
import { MapData, countryOf } from './map-data';
import { Camera, Colours, colours, paint } from './paint';
import { Shape, borderNear, inside, km, latitude, mercator } from './shapes';
import { useMapTexts } from './texts';

/** Pixels per degree from which a press places a pin well enough, away from a border. */
const NEAR = 44;
/** A map lower than this has its buttons in a row, see the styles; and how much they cover. */
const LOW = 176;
const BUTTONS = 56;
/** How near a border must be to the finger for a press to come closer still, in pixels. */
const FINGER = 24;
/** No map comes closer than this across its width, in km. */
const CLOSEST = 5;
const WORLD: View = { west: -180, south: -60, east: 180, north: 80 };
const FLIGHT = 380;

/**
 * A map that fills its box. `still` is only looked at; `look` can also be moved and zoomed; `pin`
 * too, and a press places a pin and comes closer; `press` is moved, but a press does not zoom, and
 * it is not held to the map's view; `name` too, and a press picks a mark.
 */
@Component({
  selector: 'app-map',
  imports: [Icon, TranslatePipe],
  template: `
    <div class="view">
      <canvas
        #canvas
        [class.still]="use() === 'still'"
        [class.looked]="use() === 'look'"
        [class.aimed]="use() === 'pin' || use() === 'press' || use() === 'name'"
        [attr.role]="use() === 'still' ? 'img' : 'application'"
        [attr.tabindex]="use() === 'still' ? null : 0"
        [attr.aria-label]="label() | translate"
        (pointerdown)="down($event)"
        (pointermove)="move($event)"
        (pointerup)="up($event)"
        (pointercancel)="up($event)"
        (wheel)="wheel($event)"
        (keydown)="key($event)"
      ></canvas>
      @if (use() === 'press' || use() === 'name') {
        <span class="cross" aria-hidden="true"></span>
      }
      @if (failed()) {
        <div class="state">
          <p class="banner error" role="alert">
            <app-icon name="alert" /><span>{{ 'map.failed' | translate }}</span>
          </p>
          <button type="button" class="button" (click)="fetch()">
            {{ 'media.retry' | translate }}
          </button>
        </div>
      } @else if (!ready()) {
        <p class="state soft" role="status">{{ 'map.loading' | translate }}</p>
      } @else if (use() !== 'still') {
        <span class="zooms">
          <button
            type="button"
            class="button square"
            [attr.aria-label]="'map.closer' | translate"
            (click)="zoom(2)"
          >
            +
          </button>
          <button
            type="button"
            class="button square"
            [attr.aria-label]="'map.farther' | translate"
            (click)="zoom(0.5)"
          >
            −
          </button>
          <button
            type="button"
            class="button square"
            [attr.aria-label]="'map.all' | translate"
            (click)="showAll()"
          >
            <app-icon name="globe" />
          </button>
        </span>
      }
    </div>
    <!-- Under the map, not over it: it tells about what is marked there. -->
    @if (ready() && (answer() || others().length)) {
      <p class="caption" [class.small]="use() !== 'still'" role="status">
        @if (answer(); as answer) {
          <strong>{{ 'map.right' | translate: { name: answer } }}</strong>
        }
        @if (distance(); as distance) {
          <span>{{ 'map.away' | translate: { distance } }}</span>
        }
        @if (others().length) {
          <span>{{ 'map.hits' | translate: { right: hits(), count: others().length } }}</span>
        }
      </p>
    }
  `,
  styles: `
    /* Mixed from the theme's colours here, so that the first download has none of it. */
    :host {
      --map-sea: light-dark(
        color-mix(in srgb, var(--color-accent) 20%, var(--color-surface)),
        var(--color-paper)
      );
      --map-land: light-dark(
        var(--color-surface),
        color-mix(in srgb, var(--color-ink-soft) 30%, var(--color-surface))
      );
      --map-coast: color-mix(in srgb, var(--color-accent) 50%, var(--color-surface));
      --map-border: var(--color-edge);
      --map-region: color-mix(in srgb, var(--color-edge) 55%, var(--color-surface));
      --map-water: color-mix(in srgb, var(--color-accent) 55%, var(--color-surface));
      --map-town: var(--color-ink-soft);
      --map-ink: var(--color-ink);
      --map-halo: var(--color-surface);
      --map-mark: color-mix(in srgb, var(--color-gold) 55%, var(--color-surface));
      --map-mark-line: var(--color-notice);
      --map-right: color-mix(in srgb, var(--color-correct) 40%, var(--color-surface));
      --map-right-line: var(--color-correct);
      --map-pin: var(--color-focus);
      --map-other: var(--color-ink-soft);
      --map-pin-line: var(--color-surface);
      --map-chosen: color-mix(in srgb, var(--color-focus) 35%, var(--color-surface));
      --map-named: color-mix(in srgb, var(--color-accent) 30%, var(--color-surface));
      --map-named-line: var(--color-accent);
      --map-wrong: color-mix(in srgb, var(--color-wrong) 35%, var(--color-surface));
      --map-wrong-line: var(--color-wrong);
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      overflow: hidden;
      border-radius: var(--radius-medium);
      background: var(--map-sea);
      text-align: center;
    }
    .view {
      container-type: size;
      position: relative;
      flex: 1;
      min-height: 0;
    }
    canvas {
      display: block;
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      touch-action: none;
      user-select: none;
    }
    canvas.still {
      touch-action: auto;
    }
    /* What is only looked at must not stop the page from scrolling, in the history above all. */
    canvas.looked {
      touch-action: pan-y;
    }
    canvas.aimed {
      cursor: crosshair;
    }
    canvas:focus-visible {
      outline-offset: -4px;
    }
    .cross {
      display: none;
      position: absolute;
      top: 50%;
      left: 50%;
      width: 1.5rem;
      height: 1.5rem;
      border: 2px solid var(--map-ink);
      border-radius: var(--radius-pill);
      translate: -50% -50%;
      pointer-events: none;
    }
    canvas:focus-visible ~ .cross {
      display: block;
    }
    .zooms {
      position: absolute;
      top: var(--space-2);
      right: var(--space-2);
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .zooms .button {
      width: var(--size-target);
      box-shadow: var(--shadow-card);
      font-size: var(--text-large);
    }
    /* In a low map the three buttons lie side by side, so that none is cut off. */
    @container (max-height: 11rem) {
      .zooms {
        flex-direction: row;
      }
    }
    .state {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      margin: 0;
      padding: var(--space-3);
    }
    .caption {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      column-gap: var(--space-3);
      width: fit-content;
      margin: var(--space-2) auto;
      padding: var(--space-1) var(--space-3);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      box-shadow: var(--shadow-card);
    }
  `,
})
export class MapView {
  readonly map = input.required<MapBlock>();
  readonly use = input<'still' | 'look' | 'pin' | 'press' | 'name'>('still');
  /** By mark id: how those that are named, or were to be, are drawn. */
  readonly looks = input<Record<string, MarkLook>>({});
  /** The mark that is being named: the map comes to it, and goes back after. */
  readonly focus = input<string | null>(null);
  readonly pin = input<Pin | null>(null);
  /** What is right: drawn and named. */
  readonly right = input<Target | null>(null);
  /** Other players' pins, with how right they are, 0 to 1. */
  readonly others = input<(Pin & { share: number })[]>([]);

  /** A press on the map, with `use` `pin` or `press`. */
  readonly pressed = output<Pin>();
  /** With `use` `name`: the mark that was pressed, or null beside them all. */
  readonly picked = output<string | null>();
  /** What is shown, when the map has been moved and has come to rest. */
  readonly moved = output<View>();

  private readonly data = inject(MapData);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  /** Counts up as files arrive, so that the map is drawn again. */
  private readonly arrived = signal(0);
  protected readonly ready = signal(false);
  protected readonly failed = signal(false);

  /** What has to be fetched, as text so that only a change of it fetches. */
  private readonly needs = computed(() => {
    const { country, layers, marks, asked } = this.map();
    const chosen = Object.values(this.looks()).flatMap(({ name }) => name ?? []);
    const areas = [
      ...[...(marks ?? []), this.right()].flatMap((target) =>
        target && 'area' in target ? target.area : [],
      ),
      ...chosen,
    ].flatMap((area) => countryOf(area) ?? []);
    return JSON.stringify({
      countries: [...new Set([...(country ? [country] : []), ...areas])],
      places:
        layers.some((layer) => ['capitals', 'towns', 'townNames'].includes(layer)) ||
        chosen.some((id) => /^p\d/.test(id)) ||
        // Their names are looked up by id, not taken from the mark.
        (!!Object.keys(this.looks()).length && !!marks?.some((mark) => 'place' in mark)),
      water: layers.includes('water'),
      names: layers.includes('townNames') && (asked || !!marks?.length),
    });
  });
  /** What decides what is shown: when it changes, the camera goes there. */
  private readonly frame = computed(() => {
    this.arrived();
    const right = this.use() === 'press' ? null : this.right();
    // Its outline may come later than the value.
    const known = !right || !('area' in right) || !!this.data.shape(right.area);
    return JSON.stringify([this.map().view, right && known ? [right, this.others()] : null]);
  });

  protected readonly label = computed(() => {
    const labels = {
      still: 'map.still',
      look: 'map.look',
      press: 'map.press',
      pin: 'map.pin',
      name: 'map.name',
    };
    return labels[this.use()];
  });
  protected readonly answer = computed(() => {
    this.arrived();
    this.translate.currentLang();
    const right = this.right();
    if (!right) {
      return null;
    }
    if (!('area' in right)) {
      return right.name ?? null;
    }
    const shape = this.data.shape(right.area);
    return shape ? this.data.name(shape) : null;
  });
  protected readonly distance = computed(() => {
    const right = this.right();
    const pin = this.pin();
    if (!right || 'area' in right || !pin) {
      return null;
    }
    const away = km(pin, right);
    const round =
      away < 10
        ? Math.max(1, Math.round(away))
        : away < 100
          ? Math.round(away)
          : Math.round(away / 10) * 10;
    return round.toLocaleString(this.translate.currentLang() ?? 'en');
  });
  protected readonly hits = computed(() => this.others().filter(({ share }) => share >= 1).length);

  private width = 0;
  private height = 0;
  private ratio = 1;
  private camera: Camera | null = null;
  /** The frame that the camera was last set for. */
  private framed = '';
  private palette: Colours | null = null;
  private flight = 0;
  private resting: ReturnType<typeof setTimeout> | undefined;
  private sharpening: ReturnType<typeof setTimeout> | undefined;
  /** The last picture drawn whole, moved along while a finger moves. */
  private still: { picture: HTMLCanvasElement; camera: Camera; at: number } | null = null;
  private readonly pointers = new Map<number, [number, number]>();
  private tap: [number, number] | null = null;
  /** Whether the player has moved the camera: a box of another size then keeps it. */
  private own = false;
  private attended: string | null = null;
  /** Where the camera was before it went to a mark. */
  private back: Camera | null = null;

  constructor() {
    useMapTexts();
    afterRenderEffect(() => {
      this.needs();
      untracked(() => this.fetch());
    });
    afterRenderEffect(() => {
      this.arrived();
      this.ready();
      this.map();
      this.use();
      this.pin();
      this.right();
      this.others();
      this.looks();
      this.translate.currentLang();
      this.frame();
      untracked(() => this.size());
    });
    afterRenderEffect(() => {
      const focus = this.focus();
      this.arrived();
      untracked(() => this.attend(focus));
    });
    const sized =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.size());
    afterRenderEffect(() => sized?.observe(this.canvas().nativeElement));
    const dark =
      typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)');
    const recolour = () => {
      this.palette = null;
      this.draw();
    };
    dark?.addEventListener('change', recolour);
    // A font that arrives later is what names are written in.
    void document.fonts?.ready.then(() => this.draw());
    inject(DestroyRef).onDestroy(() => {
      sized?.disconnect();
      dark?.removeEventListener('change', recolour);
      cancelAnimationFrame(this.flight);
      clearTimeout(this.resting);
      clearTimeout(this.sharpening);
    });
  }

  protected fetch(): void {
    const needs = JSON.parse(untracked(this.needs)) as {
      countries: string[];
      places: boolean;
      water: boolean;
      names: boolean;
    };
    this.failed.set(false);
    Promise.all([
      this.data.load(),
      ...needs.countries.map((country) => this.data.load(country)),
      needs.places ? this.data.loadPlaces() : null,
      needs.water ? this.data.loadWater() : null,
      needs.names ? this.data.loadRegionNames() : null,
    ]).then(
      () => {
        this.ready.set(true);
        this.arrived.update((count) => count + 1);
      },
      () => this.failed.set(true),
    );
  }

  /** Takes the size of the box, sets the camera if what is to be shown has changed, and draws. */
  private size(): void {
    const canvas = this.canvas().nativeElement;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) {
      return;
    }
    // The studio's preview is scaled down.
    const scaled = canvas.getBoundingClientRect().width / width || 1;
    const ratio = Math.min(3, Math.max(1, (globalThis.devicePixelRatio || 1) * scaled));
    const resized = width !== this.width || height !== this.height || ratio !== this.ratio;
    if (resized) {
      this.width = width;
      this.height = height;
      this.ratio = ratio;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      this.still = null;
    }
    const frame = untracked(this.frame);
    if (frame !== this.framed) {
      const first = !this.framed;
      this.framed = frame;
      this.own = false;
      const to = this.home();
      if (first || !this.camera) {
        this.camera = to;
      } else {
        this.fly(to);
        return;
      }
    } else if (resized) {
      // A flight to where a box of another size had it must not go on.
      cancelAnimationFrame(this.flight);
      // As when the phone is turned: what the player has zoomed to stays. A mark that is being
      // named is framed anew, also when an on-screen keyboard takes room.
      const spot = this.attended ? this.data.position(this.attended) : null;
      this.camera = spot
        ? this.closeTo(this.attended!, spot)
        : this.own && this.camera
          ? this.limit(this.camera)
          : this.home();
    }
    this.draw();
  }

  /** Comes to the mark, closer to a small one, and goes back when there is none. */
  private attend(id: string | null): void {
    const camera = this.camera;
    if (id === this.attended || !camera) {
      return;
    }
    const spot = id ? this.data.position(id) : null;
    if (id && !spot) {
      return;
    }
    this.attended = id;
    if (!id || !spot) {
      if (this.back) {
        // Unless the player has moved the map, home: what was left may have been on its way there.
        this.fly(this.own ? this.back : this.home());
        this.back = null;
      }
      return;
    }
    this.back ??= { ...camera };
    this.fly(this.closeTo(id, spot));
  }

  /**
   * The mark in the middle, so large that it is told from its neighbours, also in the little that
   * a keyboard leaves. A small one has its ring, and some land around it.
   */
  private closeTo(id: string, spot: Pin): Camera {
    const shape = this.data.shape(id);
    // By the width: above a keyboard the height says little of how far apart things are.
    const { west: left, east: right } = this.map().view;
    const whole = this.width / (right - left);
    let s = whole * 4;
    if (shape) {
      const [west, south, east, north] = shape.main;
      const fill =
        0.4 *
        Math.min(
          this.width / Math.max(east - west, 1e-6),
          this.height / Math.max(mercator(north) - mercator(south), 1e-6),
        );
      s = Math.min(Math.max(fill, whole), whole * 8);
    }
    return this.limit({ x: spot.lon, y: mercator(spot.lat), s });
  }

  /** What a finger means: a small mark by its ring, then what it is in, then what is near. */
  private markAt(x: number, y: number): string | null {
    const camera = this.camera!;
    const at = (lon: number, lat: number) => [
      (lon - camera.x) * camera.s + this.width / 2,
      (camera.y - mercator(lat)) * camera.s + this.height / 2,
    ];
    interface Spot {
      id: string;
      shape?: Shape;
      far: number;
      size: number;
    }
    const marks = (this.map().marks ?? []).flatMap((mark): Spot[] => {
      const id = markId(mark);
      if (!('area' in mark)) {
        const [ax, ay] = at(mark.lon, mark.lat);
        return [{ id, shape: undefined, far: Math.hypot(ax - x, ay - y), size: 0 }];
      }
      const shape = this.data.shape(mark.area);
      if (!shape) {
        return [];
      }
      const [west, south, east, north] = shape.main;
      const [ax, ay] = at(west, north);
      const [bx, by] = at(east, south);
      const far = Math.hypot((ax + bx) / 2 - x, (ay + by) / 2 - y);
      return [{ id, shape, far, size: Math.max(bx - ax, by - ay) }];
    });
    const small = marks
      .filter(({ size, far }) => size < 22 && far < 22)
      .sort((a, b) => a.far - b.far)[0];
    if (small) {
      return small.id;
    }
    const pin = this.geo(x, y);
    const hit =
      marks.find(({ shape }) => shape && inside(shape, pin)) ??
      marks.find(({ shape }) => shape && borderNear([shape], pin, FINGER / camera.s));
    return hit?.id ?? null;
  }

  /** The camera that shows the box, with room in pixels at its sides, and above and below it. */
  private fit({ west, south, east, north }: View, side = 0, above = 0, below = 0): Camera {
    const top = mercator(north);
    const bottom = mercator(south);
    const s = Math.min(
      (this.width - 2 * side) / (east - west),
      (this.height - above - below) / (bottom - top),
    );
    return { x: (west + east) / 2, y: (top + bottom) / 2 + (below - above) / 2 / s, s };
  }

  /** What is shown from the start: the map's view, or what is right and most pins. */
  private home(): Camera {
    const right = untracked(this.right);
    const area = right && 'area' in right ? this.data.shape(right.area) : undefined;
    if (!right || untracked(this.use) === 'press' || ('area' in right && !area)) {
      // In a low map the three buttons lie in a row at the top: what is shown goes below them.
      const low = untracked(this.use) !== 'still' && this.height < LOW;
      return this.fit(untracked(this.map).view, 0, low ? BUTTONS : 0);
    }
    const centre = 'area' in right ? { lon: area!.at[0], lat: area!.at[1] } : right;
    const box = area
      ? { ...area.view }
      : { west: centre.lon, east: centre.lon, south: centre.lat, north: centre.lat };
    const own = untracked(this.pin);
    const others = [...untracked(this.others)].sort((a, b) => km(a, centre) - km(b, centre));
    // The farthest are left out, or one wild guess would show the whole world.
    const kept = others.length > 2 ? others.slice(0, Math.ceil(others.length * 0.7)) : others;
    for (const { lat, lon } of [...kept, ...(own ? [own] : [])]) {
      box.west = Math.min(box.west, lon);
      box.east = Math.max(box.east, lon);
      box.south = Math.min(box.south, lat);
      box.north = Math.max(box.north, lat);
    }
    const least = Math.max(0, (7 - Math.max(box.east - box.west, box.north - box.south)) / 2);
    return this.fit(
      {
        west: box.west - least,
        east: box.east + least,
        south: box.south - least,
        north: box.north + least,
      },
      // Room for a pin, which stands above its point, and for the words below.
      24,
      48,
      // The words are larger on the big screen.
      untracked(this.use) === 'still' ? 88 : 56,
    );
  }

  /** Keeps the camera within what may be shown, and no closer than 5 km across. */
  private limit({ x, y, s }: Camera): Camera {
    const wide = this.right() || this.use() === 'press' ? WORLD : this.map().view;
    const least = this.fit(wide).s;
    const most = (this.width * 111.32 * Math.cos((latitude(y) * Math.PI) / 180)) / CLOSEST;
    const scale = Math.max(least, Math.min(Math.max(most, least), s));
    const within = (value: number, from: number, to: number, size: number) => {
      const half = size / 2 / scale;
      return to - from <= 2 * half
        ? (from + to) / 2
        : Math.max(from + half, Math.min(to - half, value));
    };
    // The studio may go further north and south than a player sees from the start.
    const free = this.use() === 'press';
    return {
      x: within(x, wide.west, wide.east, this.width),
      y: within(
        y,
        mercator(free ? 85 : wide.north),
        mercator(free ? -85 : wide.south),
        this.height,
      ),
      s: scale,
    };
  }

  private geo(x: number, y: number): Pin {
    const camera = this.camera!;
    return {
      lon: Math.max(-180, Math.min(180, (x - this.width / 2) / camera.s + camera.x)),
      lat: latitude((y - this.height / 2) / camera.s + camera.y),
    };
  }

  private px({ lat, lon }: Pin): [number, number] {
    const { x, y, s } = this.camera!;
    return [(lon - x) * s + this.width / 2, (mercator(lat) - y) * s + this.height / 2];
  }

  /** The camera zoomed by `factor` with what is at the point staying there. */
  private about(x: number, y: number, factor: number): Camera {
    const camera = this.camera!;
    const atX = (x - this.width / 2) / camera.s + camera.x;
    const atY = (y - this.height / 2) / camera.s + camera.y;
    const { s } = this.limit({ ...camera, s: camera.s * factor });
    return this.limit({ x: atX - (x - this.width / 2) / s, y: atY - (y - this.height / 2) / s, s });
  }

  private fly(target: Camera): void {
    const to = this.limit(target);
    const from = this.camera!;
    cancelAnimationFrame(this.flight);
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.camera = to;
      this.draw();
      return;
    }
    const began = performance.now();
    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - began) / FLIGHT));
      const eased = 1 - (1 - k) ** 3;
      const s = from.s * (to.s / from.s) ** eased;
      // So that the point that stays still on the screen is the same throughout.
      const m =
        Math.abs(to.s / from.s - 1) < 1e-3 ? eased : (1 / s - 1 / from.s) / (1 / to.s - 1 / from.s);
      this.camera = { x: from.x + (to.x - from.x) * m, y: from.y + (to.y - from.y) * m, s };
      if (k < 1) {
        this.glide();
        this.flight = requestAnimationFrame(step);
      } else {
        this.camera = to;
        this.draw();
      }
    };
    this.flight = requestAnimationFrame(step);
  }

  private draw(): void {
    clearTimeout(this.sharpening);
    const canvas = this.canvas().nativeElement;
    const context = canvas.getContext('2d');
    if (!context || !this.camera || !this.width || !untracked(this.ready)) {
      return;
    }
    this.palette ??= colours(this.host.nativeElement);
    const { layers, country, marks, asked } = untracked(this.map);
    paint(
      context,
      this.data,
      {
        layers: new Set(layers),
        country,
        marks: marks ?? [],
        right: untracked(this.right),
        pin: untracked(this.pin),
        others: untracked(this.others),
        asked: !!asked || !!marks?.length || untracked(this.use) === 'pin',
        looks: untracked(this.looks),
      },
      this.camera,
      this.width,
      this.height,
      this.ratio,
      this.palette,
    );
    if (untracked(this.use) === 'still') {
      return;
    }
    const picture = this.still?.picture ?? document.createElement('canvas');
    picture.width = canvas.width;
    picture.height = canvas.height;
    picture.getContext('2d')!.drawImage(canvas, 0, 0);
    this.still = { picture, camera: { ...this.camera }, at: performance.now() };
  }

  /** While the map moves, the last picture is moved along: drawing anew takes a phone too long. */
  private glide(): void {
    const still = this.still;
    const canvas = this.canvas().nativeElement;
    const context = canvas.getContext('2d');
    if (!still || !context || !this.camera || performance.now() - still.at > 220) {
      this.draw();
      return;
    }
    const { x, y, s } = this.camera;
    const k = s / still.camera.s;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = this.palette!.sea;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      still.picture,
      ((still.camera.x - x) * s + (this.width / 2) * (1 - k)) * this.ratio,
      ((still.camera.y - y) * s + (this.height / 2) * (1 - k)) * this.ratio,
      canvas.width * k,
      canvas.height * k,
    );
    clearTimeout(this.sharpening);
    this.sharpening = setTimeout(() => this.draw(), 90);
  }

  /** Tells of the new view, once the map has been still for a moment. */
  private report(): void {
    clearTimeout(this.resting);
    this.resting = setTimeout(() => {
      const northWest = this.geo(0, 0);
      const southEast = this.geo(this.width, this.height);
      this.moved.emit({
        west: northWest.lon,
        south: Math.max(-85, southEast.lat),
        east: southEast.lon,
        north: Math.min(85, northWest.lat),
      });
    }, FLIGHT + 40);
  }

  /** The point of an event in the canvas's own pixels, also when the preview is scaled. */
  private at(event: MouseEvent): [number, number] {
    const rect = this.canvas().nativeElement.getBoundingClientRect();
    return [
      ((event.clientX - rect.left) * this.width) / (rect.width || this.width),
      ((event.clientY - rect.top) * this.height) / (rect.height || this.height),
    ];
  }

  protected down(event: PointerEvent): void {
    if (this.use() === 'still' || event.button || !this.camera) {
      return;
    }
    cancelAnimationFrame(this.flight);
    try {
      this.canvas().nativeElement.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that is gone already: it moves nothing.
    }
    const point = this.at(event);
    this.pointers.set(event.pointerId, point);
    this.tap = this.pointers.size === 1 ? point : null;
  }

  protected move(event: PointerEvent): void {
    const before = this.pointers.get(event.pointerId);
    if (!before) {
      return;
    }
    const point = this.at(event);
    // A finger that presses is never quite still.
    if (this.tap && Math.hypot(point[0] - this.tap[0], point[1] - this.tap[1]) < 9) {
      return;
    }
    this.tap = null;
    this.own = true;
    const camera = this.camera!;
    const pan = (dx: number, dy: number) =>
      this.limit({
        x: this.camera!.x - dx / camera.s,
        y: this.camera!.y - dy / camera.s,
        s: camera.s,
      });
    const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) {
      this.camera = pan(point[0] - before[0], point[1] - before[1]);
    } else {
      this.camera = pan((point[0] - before[0]) / 2, (point[1] - before[1]) / 2);
      const apart = (a: [number, number]) => Math.hypot(a[0] - other[0], a[1] - other[1]);
      this.camera = this.about(
        (point[0] + other[0]) / 2,
        (point[1] + other[1]) / 2,
        apart(point) / Math.max(1, apart(before)),
      );
    }
    this.pointers.set(event.pointerId, point);
    this.report();
    this.glide();
  }

  protected up(event: PointerEvent): void {
    const had = this.pointers.delete(event.pointerId);
    if (had && this.tap && event.type === 'pointerup' && !this.pointers.size) {
      this.press(...this.tap);
      this.tap = null;
    }
  }

  protected wheel(event: WheelEvent): void {
    if (this.use() === 'still' || !this.camera) {
      return;
    }
    event.preventDefault();
    cancelAnimationFrame(this.flight);
    this.own = true;
    this.camera = this.about(...this.at(event), Math.exp(-event.deltaY * 0.0022));
    this.report();
    this.glide();
  }

  /** A press places the pin, and with `pin` comes closer around it while a finger is too wide. */
  private press(x: number, y: number): void {
    if (this.use() === 'name') {
      this.picked.emit(this.markAt(x, y));
      return;
    }
    if (this.use() !== 'pin' && this.use() !== 'press') {
      return;
    }
    this.own = true;
    const pin = this.geo(x, y);
    this.pressed.emit(pin);
    if (this.use() !== 'pin') {
      return;
    }
    const { s } = this.camera!;
    const to = { x: pin.lon, y: mercator(pin.lat) };
    if (s < NEAR) {
      this.fly({ ...to, s: Math.min(NEAR + 4, s * 4) });
    } else {
      const { country } = this.map();
      const shapes = [...this.data.countries(), ...(country ? this.data.regions(country) : [])];
      if (!borderNear(shapes, pin, FINGER / s)) {
        return;
      }
      this.fly({ ...to, s: s * 4 });
    }
    this.report();
  }

  protected zoom(factor: number): void {
    if (!this.camera) {
      return;
    }
    const pin = this.pin();
    const at = pin && this.px(pin);
    const shown = at && at[0] > 0 && at[1] > 0 && at[0] < this.width && at[1] < this.height;
    this.own = true;
    this.fly(this.about(...(shown && factor > 1 ? at : this.middle()), factor));
    this.report();
  }

  private middle(): [number, number] {
    return [this.width / 2, this.height / 2];
  }

  protected showAll(): void {
    if (this.camera) {
      this.own = false;
      this.fly(this.home());
      this.report();
    }
  }

  /** Arrows move the pin, or else the map; Enter presses at the pin or in the middle. */
  protected key(event: KeyboardEvent): void {
    if (this.use() === 'still' || !this.camera) {
      return;
    }
    const arrows: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const arrow = arrows[event.key];
    const pin = this.use() === 'pin' ? this.pin() : null;
    if (event.key === '+' || event.key === '-') {
      this.zoom(event.key === '+' ? 2 : 0.5);
    } else if (event.key === 'Enter' && this.use() !== 'look') {
      if (!event.repeat) {
        this.press(...(pin ? this.px(pin) : this.middle()));
      }
    } else if (arrow && this.use() === 'pin') {
      // The first arrow places the pin in the middle.
      const [x, y] = pin ? this.px(pin) : this.middle();
      const step = !pin ? 0 : event.shiftKey ? 40 : 10;
      const next: [number, number] = [x + arrow[0] * step, y + arrow[1] * step];
      const to = this.geo(...next);
      if (next[0] < 30 || next[1] < 30 || next[0] > this.width - 30 || next[1] > this.height - 30) {
        this.camera = this.limit({ ...this.camera, x: to.lon, y: mercator(to.lat) });
        this.report();
        this.draw();
      }
      this.pressed.emit(to);
    } else if (arrow) {
      this.own = true;
      this.camera = this.limit({
        x: this.camera.x + (arrow[0] * 40) / this.camera.s,
        y: this.camera.y + (arrow[1] * 40) / this.camera.s,
        s: this.camera.s,
      });
      this.report();
      this.draw();
    } else {
      return;
    }
    event.preventDefault();
  }
}
