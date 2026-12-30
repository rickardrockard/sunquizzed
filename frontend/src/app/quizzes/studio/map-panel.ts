import { Component, computed, effect, inject, input, linkedSignal, model, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MapView } from '../../map/map';
import type { Found, MapBlock, Pin, Target, View } from '../../map/map';
import { MapData } from '../../map/map-data';
import { Icon } from '../../ui/icon';
import {
  DISTANCE,
  MAX_MARKS,
  MAX_PLACE,
  Model,
  PARTLY_FROM,
  PinAsk,
  WITH_COUNTRY,
  WORLD,
  blocks,
  mapBlock,
  pinRight,
} from './model';

const box = (west: number, south: number, east: number, north: number): View => ({
  west,
  south,
  east,
  north,
});

/** What can be shown besides a country, by the name of its text. */
const PARTS = [
  { id: 'world', name: 'studio.map.part.world', view: WORLD },
  { id: 'europe', name: 'studio.map.part.europe', view: box(-25, 34, 45, 71) },
  { id: 'nordic', name: 'studio.map.part.nordic', view: box(-25, 54, 32, 71.5) },
  { id: 'africa', name: 'studio.map.part.africa', view: box(-20, -36, 53, 38) },
  { id: 'asia', name: 'studio.map.part.asia', view: box(26, -11, 150, 60) },
  { id: 'north', name: 'studio.map.part.north', view: box(-168, 7, -52, 73) },
  { id: 'south', name: 'studio.map.part.south', view: box(-93, -56, -33, 14) },
  { id: 'oceania', name: 'studio.map.part.oceania', view: box(110, -48, 180, 5) },
];

const LAYERS = [
  { id: 'borders', name: 'studio.map.layer.borders' },
  { id: 'names', name: 'studio.map.layer.names' },
  { id: 'regions', name: 'studio.map.layer.regions' },
  { id: 'regionNames', name: 'studio.map.layer.regionNames' },
  { id: 'capitals', name: 'studio.map.layer.capitals' },
  { id: 'towns', name: 'studio.map.layer.towns' },
  { id: 'townNames', name: 'studio.map.layer.townNames' },
  { id: 'water', name: 'studio.map.layer.water' },
  { id: 'around', name: 'studio.map.layer.around' },
];

/** A region's id has a dash, after its country's. */
const countryOf = (area: string) => (area.includes('-') ? area.split('-')[0] : null);

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

/** A view within what the server takes. */
function within({ west, south, east, north }: View): View {
  const clamp = (low: number, high: number, limit: number) => {
    const from = Math.max(-limit, Math.min(limit - 0.05, round(low, 2)));
    return [from, Math.min(limit, Math.max(round(high, 2), round(from + 0.05, 2)))];
  };
  const x = clamp(west, east, 180);
  const y = clamp(south, north, 85);
  return { west: x[0], south: y[0], east: x[1], north: y[1] };
}

const same = (a: View, b: View) =>
  a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;

const inside = (view: View, { west, south, east, north }: View) => {
  const x = (west + east) / 2;
  const y = (south + north) / 2;
  return x >= view.west && x <= view.east && y >= view.south && y <= view.north;
};

/** A map of the question: what it shows and draws, what is marked, and what is right. */
@Component({
  selector: 'app-studio-map',
  imports: [Icon, MapView, TranslatePipe],
  templateUrl: './map-panel.html',
  styleUrl: './map-panel.css',
})
export class StudioMap {
  readonly design = model.required<Model>();
  readonly blockId = input.required<string>();
  /** Players put their pin on this map. */
  readonly asked = input.required<boolean>();
  readonly points = input.required<number>();

  private readonly data = inject(MapData);
  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;

  protected readonly parts = PARTS;
  protected readonly distance = DISTANCE;
  protected readonly maxPlace = MAX_PLACE;
  protected readonly partly = computed(() => this.points() === 0 || this.points() >= PARTLY_FROM);

  private readonly block = computed(
    () => blocks(this.design()).find((block) => block.id === this.blockId())!,
  );
  protected readonly settings = computed(() => this.block().map!);
  protected readonly shown = computed(() => mapBlock(this.settings()));
  protected readonly ask = computed(() => {
    const { ask } = this.design();
    return this.asked() && ask.do === 'pin' ? ask : null;
  });
  protected readonly marks = computed(() => this.settings().marks ?? []);
  /** On the map of the pin: whether a press and a search choose what is right, or mark. */
  protected readonly choosing = signal<'right' | 'mark'>('right');
  protected readonly marking = computed(() => !this.ask() || this.choosing() === 'mark');
  /** What a press on land chooses. */
  protected readonly press = signal<'area' | 'place'>('area');

  /** `loading` until the countries are there, and `failed` if they cannot be had. */
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly attempt = signal(0);
  private readonly countries = computed(() => (this.state() === 'ready' ? this.data.areas() : []));
  protected readonly sorted = computed(() => {
    const language = this.language() ?? 'en';
    return [...this.countries()].sort((a, b) => a.name.localeCompare(b.name, language));
  });

  protected readonly part = computed(() => {
    const { view, country } = this.settings();
    const part = PARTS.find((part) => same(part.view, view));
    if (part && !country) {
      return part.id;
    }
    const found = this.countries().find(
      (other) => (!country || other.id === country) && same(within(other.box), view),
    );
    return found ? `c:${found.id}` : 'own';
  });

  protected readonly layers = computed(() =>
    LAYERS.filter((layer) => this.settings().country || !WITH_COUNTRY.includes(layer.id)),
  );

  /** The layer that would name what is right, and so is left out for players. */
  protected readonly secret = computed(() => {
    const right = this.ask()?.right;
    if (!right) {
      return null;
    }
    const kind = !('area' in right) ? 'town' : countryOf(right.area) ? 'region' : 'country';
    const layer = { town: 'townNames', region: 'regionNames', country: 'names' }[kind];
    return this.shown().layers.includes(layer) ? `studio.map.secret.${kind}` : null;
  });

  protected readonly written = signal('');
  protected readonly found = signal<Found[] | null>(null);
  /** The names of areas that have been found or pressed. */
  private readonly names = linkedSignal<string | undefined, Map<string, string>>({
    source: this.language,
    computation: () => new Map(),
  });

  constructor() {
    effect((onCleanup) => {
      this.attempt();
      const country = this.settings().country;
      let current = true;
      onCleanup(() => (current = false));
      this.data.load(country).then(
        () => current && this.state.set('ready'),
        () => current && this.state.set('failed'),
      );
    });
  }

  protected retry(): void {
    this.state.set('loading');
    this.attempt.update((attempt) => attempt + 1);
  }

  protected nameOf(target: Target): string {
    if (!('area' in target)) {
      return target.name ?? '';
    }
    return (
      this.countries().find((country) => country.id === target.area)?.name ??
      this.names().get(target.area) ??
      target.area
    );
  }

  protected search(text: string): void {
    this.written.set(text);
    if (!text.trim()) {
      this.found.set(null);
      return;
    }
    void this.data.search(text).then(
      (found) => this.written() === text && this.found.set(found.slice(0, 6)),
      () => this.written() === text && this.state.set('failed'),
    );
  }

  protected isMarked(found: Found): boolean {
    return this.marking() && this.marks().some((mark) => this.alike(mark, found));
  }

  /** A search result was chosen. */
  protected take(found: Found): void {
    const target: Target =
      'area' in found
        ? { area: found.area }
        : { lat: round(found.lat, 4), lon: round(found.lon, 4), name: found.name };
    if ('area' in target) {
      this.remember(target.area, found.name);
    }
    this.choose(target, found.box);
    this.written.set('');
    this.found.set(null);
  }

  protected pressed(pin: Pin): void {
    const view = this.settings().view;
    if (this.marking()) {
      const near = (view.east - view.west) * 0.03;
      const at = this.marks().findIndex((mark) =>
        'area' in mark
          ? this.data.areaAt(pin, countryOf(mark.area) ?? undefined)?.id === mark.area
          : Math.hypot(mark.lat - pin.lat, mark.lon - pin.lon) < near,
      );
      if (at >= 0) {
        this.unmark(at);
        return;
      }
    }
    const { country, layers } = this.shown();
    const area =
      this.press() === 'area'
        ? ((country && layers.includes('regions') ? this.data.areaAt(pin, country) : null) ??
          this.data.areaAt(pin))
        : null;
    if (area) {
      this.remember(area.id, area.name);
      this.choose({ area: area.id });
    } else {
      this.choose({
        lat: round(pin.lat, 4),
        lon: round(pin.lon, 4),
        name: this.translate.instant('studio.map.point'),
      });
    }
  }

  private remember(area: string, name: string): void {
    this.names.update((names) => new Map(names).set(area, name));
  }

  private alike(mark: Target, other: Target): boolean {
    return 'area' in mark
      ? 'area' in other && mark.area === other.area
      : 'lat' in other && mark.lat === round(other.lat, 4) && mark.lon === round(other.lon, 4);
  }

  /** Makes the target right, or marks or unmarks it, and shows it if it is out of sight. */
  private choose(target: Target, found?: View): void {
    this.change((map, ask) => {
      if (ask && !this.marking()) {
        ask.right = target;
      } else {
        const marks = map.marks ?? [];
        const at = marks.findIndex((mark) => this.alike(mark, target));
        if (at >= 0) {
          map.marks = marks.filter((_, i) => i !== at);
          return;
        }
        if (marks.length >= MAX_MARKS) {
          return;
        }
        map.marks = [...marks, target];
      }
      if (found) {
        this.reveal(map, target, found);
      }
    });
  }

  private reveal(map: MapBlock, target: Target, found: View): void {
    const country = 'area' in target ? countryOf(target.area) : null;
    if (country) {
      if (map.country !== country || !inside(map.view, found)) {
        const whole = this.countries().find((other) => other.id === country);
        map.view = whole ? within(whole.box) : within(found);
        map.country = country;
        map.layers = [...new Set([...map.layers, 'regions'])];
      }
    } else if (!inside(map.view, found)) {
      map.view = WORLD;
      delete map.country;
    }
  }

  protected unmark(at: number): void {
    this.change((map) => (map.marks = map.marks!.filter((_, i) => i !== at)));
  }

  protected clear(): void {
    this.change((_, ask) => (ask!.right = null));
  }

  protected rename(event: Event): void {
    const name = (event.target as HTMLInputElement).value;
    this.change((_, ask) => (ask!.right = { ...(ask!.right as Target & Pin), name }));
  }

  protected setDistance(which: 'full' | 'none', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.change((_, ask) => (ask![which] = value));
  }

  /** Whether the distance stops the question from being saved. */
  protected wrong(which: 'full' | 'none'): boolean {
    const ask = this.ask()!;
    const made = (changed: Partial<PinAsk>) =>
      pinRight({ ...ask, right: { lat: 0, lon: 0, name: '-' }, ...changed }, this.points());
    return !made({}) && (which === 'full' ? !made({ none: '20000' }) : !!made({ none: '20000' }));
  }

  protected moved(view: View): void {
    this.change((map) => (map.view = within(view)));
  }

  protected show(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const part = PARTS.find((part) => part.id === value);
    if (part) {
      this.change((map) => {
        map.view = part.view;
        delete map.country;
      });
      return;
    }
    const country = this.countries().find((country) => `c:${country.id}` === value);
    if (!country) {
      return;
    }
    const view = within(country.box);
    this.change((map) => {
      map.view = view;
      delete map.country;
    });
    void this.data.load(country.id).then(
      // Only if the host has not chosen something else meanwhile.
      () =>
        same(this.settings().view, view) &&
        this.change((map) => {
          map.country = country.id;
          map.layers = [...new Set([...map.layers, 'regions'])];
        }),
      () => undefined,
    );
  }

  protected toggle(layer: string): void {
    this.change((map) => {
      if (map.layers.includes(layer)) {
        map.layers = map.layers.filter((other) => other !== layer);
        return;
      }
      const needs =
        layer === 'regionNames'
          ? ['regions']
          : layer === 'townNames' && !map.layers.includes('towns')
            ? ['capitals']
            : [];
      map.layers = [...new Set([...map.layers, ...needs, layer])];
    });
  }

  private change(edit: (map: MapBlock, ask: PinAsk | null) => unknown): void {
    const design = structuredClone(this.design());
    const map = blocks(design).find((block) => block.id === this.blockId())!.map!;
    edit(map, this.asked() && design.ask.do === 'pin' ? design.ask : null);
    this.design.set(design);
  }
}
