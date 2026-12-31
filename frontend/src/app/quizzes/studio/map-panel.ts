import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  signal,
  untracked,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MapView } from '../../map/map-view';
import { markId } from '../../map/map';
import type { Found, Pin, Target, View } from '../../map/map';
import { MapData, countryOf } from '../../map/map-data';
import { Icon } from '../../ui/icon';
import {
  DISTANCE,
  MAX_MARKS,
  MAX_PLACE,
  MapAsk,
  MapSet,
  MapSettings,
  Model,
  PARTLY_FROM,
  WITH_COUNTRY,
  WORLD,
  blocks,
  mapBlock,
  pinRight,
} from './model';
import { nextLayerStep, stepsOfBlocks } from './clues';
import { CONTINENTS, Sets } from './sets';
import { Help } from '../../help/help';

const box = (west: number, south: number, east: number, north: number): View => ({
  west,
  south,
  east,
  north,
});

/** What can be shown besides a country, by the name of its text. */
const PARTS = [
  { id: 'world', name: 'studio.map.part.world', view: WORLD },
  { id: 'europe', name: 'studio.map.part.europe', view: box(-25, 31, 45, 71) },
  { id: 'nordic', name: 'studio.map.part.nordic', view: box(-25, 54, 32, 71.5) },
  { id: 'africa', name: 'studio.map.part.africa', view: box(-20, -36, 53, 38) },
  { id: 'asia', name: 'studio.map.part.asia', view: box(26, -11, 150, 60) },
  { id: 'north', name: 'studio.map.part.north', view: box(-168, 7, -52, 73) },
  { id: 'south', name: 'studio.map.part.south', view: box(-93, -56, -33, 14) },
  { id: 'oceania', name: 'studio.map.part.oceania', view: box(110, -48, 180, 5) },
];

/** The part of the world that shows a set. */
const WHERE: Record<string, string> = {
  africa: 'africa',
  asia: 'asia',
  europe: 'europe',
  'north-america': 'north',
  'south-america': 'south',
  oceania: 'oceania',
  world: 'world',
};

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
  imports: [Help, Icon, MapView, TranslatePipe],
  templateUrl: './map-panel.html',
  styleUrls: ['./map-panel.css', './seg.css', './switch.css'],
})
export class StudioMap {
  readonly design = model.required<Model>();
  readonly blockId = input.required<string>();
  /** Players put their pin on this map. */
  readonly asked = input.required<boolean>();
  readonly points = input.required<number>();

  private readonly data = inject(MapData);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly sets = inject(Sets);
  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;

  protected readonly parts = PARTS;
  protected readonly distance = DISTANCE;
  protected readonly maxPlace = MAX_PLACE;
  private readonly asksRegion = computed(() => {
    const targets = [this.ask()?.right, ...this.marks()];
    return targets.some((target) => target && 'area' in target && countryOf(target.area));
  });
  protected readonly partly = computed(() => this.points() === 0 || this.points() >= PARTLY_FROM);

  private readonly block = computed(() =>
    blocks(this.design()).find((block) => block.id === this.blockId())!,
  );
  protected readonly settings = computed(() => this.block().map!);
  protected readonly shown = computed(() =>
    mapBlock({ ...this.settings(), marks: this.marks(), set: undefined }),
  );
  /** What players do on this map, if they answer here. */
  protected readonly mode = computed(() => (this.asked() ? this.block().ask!.do : null));
  protected readonly ask = computed(() => (this.mode() === 'pin' ? this.block().ask! : null));
  /** All that is marked, with what the set stands for. */
  protected readonly marks = computed(() => this.sets.expand(this.settings()));
  /** As they are listed: by name, as the page's language orders them. */
  protected readonly listed = computed(() => {
    const order = new Intl.Collator(this.language() ?? 'en');
    return [...this.marks()].sort((a, b) => order.compare(this.nameOf(a), this.nameOf(b)));
  });
  protected readonly set = computed(() => this.settings().set);
  protected readonly setValue = computed(() => {
    const set = this.set();
    return set ? `${set.what}:${set.of}` : '';
  });
  protected readonly groups = computed(() => {
    const divided = this.sets.divided();
    const countries = this.sorted();
    const continent = (of: string) => `studio.map.part.${WHERE[of]}`;
    return {
      continents: CONTINENTS.map((of) => ({ of, key: continent(of) })),
      countries: countries.filter(({ id }) => divided.includes(id)),
    };
  });
  /** The countries of the set's continent that lie on another too, each with a switch. */
  protected readonly sides = computed(() => {
    const set = this.set();
    if (!set) {
      return [];
    }
    const marked = new Set(this.marks().map(markId));
    return this.sets.sides(set).map((id) => ({
      id,
      name: this.countries().find((country) => country.id === id)?.name ?? id,
      // A capital's mark is named by its place, which the switch need not know.
      on:
        set.what === 'capitals'
          ? this.sets.has(set, id) && !set.except?.includes(id)
          : marked.has(id),
    }));
  });
  /**
   * On the map of the pin: what a press and a search are for now. It begins with what is right,
   * unless that is chosen already.
   */
  protected readonly choosing = linkedSignal<string | null, 'right' | 'mark' | null>({
    source: () => this.mode(),
    computation: () => untracked(() => (this.ask()?.right ? null : 'right')),
  });
  protected readonly marking = computed(() => !this.ask() || this.choosing() === 'mark');
  /** Nothing is being chosen: a press on the map does nothing. */
  protected readonly idle = computed(() => !!this.ask() && !this.choosing());
  /** What a press on land chooses. */
  protected readonly press = signal<'area' | 'place'>('area');
  protected readonly regions = computed(
    () => !!this.shown().country && this.shown().layers.includes('regions'),
  );
  /** Where only what has a name can be marked, a place takes towns that are drawn. */
  protected readonly pressMatters = computed(
    () =>
      !this.idle() &&
      (this.mode() !== 'name' ||
        this.shown().layers.some((layer) => layer === 'towns' || layer === 'capitals')),
  );
  /** What a press does now. */
  protected readonly line = computed(() => {
    if (this.idle()) {
      return 'studio.map.lineIdle';
    }
    if (this.marking()) {
      return 'studio.map.lineMark';
    }
    if (this.press() === 'place') {
      return 'studio.map.linePlace';
    }
    return this.regions() ? 'studio.map.lineRegion' : 'studio.map.lineCountry';
  });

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
    const [layer, says] = {
      town: ['townNames', 'studio.map.secret.town'],
      region: ['regionNames', 'studio.map.secret.region'],
      country: ['names', 'studio.map.secret.country'],
    }[kind];
    return this.shown().layers.includes(layer) ? says : null;
  });

  protected readonly written = signal('');
  protected readonly found = signal<Found[] | null>(null);
  /** Whether the names of all regions are here: a saved question has only their ids. */
  private readonly named = signal(false);

  constructor() {
    effect(() => {
      this.attempt();
      this.sets.load(this.set()).catch(() => this.state.set('failed'));
    });
    effect(() => {
      this.attempt();
      const country = this.settings().country;
      this.data.load(country).then(
        () => this.state.set('ready'),
        () => this.state.set('failed'),
      );
    });
    effect(() => {
      this.attempt();
      if (this.asksRegion()) {
        this.data.loadRegionNames().then(
          () => this.named.set(true),
          () => this.state.set('failed'),
        );
      }
      // For a press on a town.
      if (this.press() === 'place') {
        this.data.loadPlaces().catch(() => this.state.set('failed'));
      }
    });
  }

  /** Chooses for one of the two from now on, and shows where it is done. */
  protected start(what: 'right' | 'mark', event?: Event): void {
    this.choosing.set(what);
    this.written.set('');
    this.found.set(null);
    const keyboard = (event as MouseEvent | undefined)?.detail === 0;
    afterNextRender(
      () => {
        const chooser = this.host.querySelector<HTMLElement>('.chooser')!;
        chooser.scrollIntoView?.({ block: 'nearest' });
        if (keyboard) {
          chooser.querySelector<HTMLInputElement>('.find')?.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected retry(): void {
    this.state.set('loading');
    this.attempt.update((attempt) => attempt + 1);
  }

  protected nameOf(target: Target): string {
    if (!('area' in target)) {
      return target.name ?? '';
    }
    if (!countryOf(target.area)) {
      return this.countries().find((country) => country.id === target.area)?.name ?? target.area;
    }
    this.language();
    const found = this.named() && this.data.regionNames().find(([id]) => id === target.area);
    return found ? this.data.name({ sv: found[1], en: found[2] }) : target.area;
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

  /** What a thing on the map is, as the key of a text and the country it names. */
  protected kindOf(target: Target, within?: string | null): { key: string; name: string } {
    if (!('area' in target)) {
      return { key: within ? 'studio.map.townIn' : 'studio.map.place', name: within ?? '' };
    }
    const country = countryOf(target.area);
    return country
      ? { key: 'studio.map.regionIn', name: this.nameOf({ area: country }) }
      : { key: 'studio.map.country', name: '' };
  }

  protected isMarked(found: Found): boolean {
    return this.marking() && this.marks().some((mark) => this.alike(mark, found));
  }

  protected setMode(mode: 'pin' | 'name'): void {
    this.change((_, ask) => (ask!.do = mode));
  }

  protected chooseSet(event: Event): void {
    const [what, of] = (event.target as HTMLSelectElement).value.split(':') as [
      MapSet['what'],
      string,
    ];
    this.change((map) => {
      if (!what) {
        delete map.set;
        return;
      }
      map.set = { what, of, islands: map.set?.islands ?? false, except: [] };
      delete map.marks;
      if (what === 'regions') {
        const country = this.countries().find((country) => country.id === of);
        if (country) {
          map.view = within(country.box);
        }
        map.country = of;
        map.layers = [...new Set([...map.layers, 'regions'])];
      } else {
        map.view = PARTS.find((part) => part.id === WHERE[of])!.view;
        delete map.country;
      }
    });
  }

  protected setIslands(event: Event): void {
    const islands = (event.target as HTMLInputElement).checked;
    this.change((map) => (map.set!.islands = islands));
  }

  /** A country on two continents, in or out. */
  protected toggleSide(id: string, on: boolean): void {
    this.change((map) => this.leaveOrAdd(map, id, on));
  }

  private leaveOrAdd(map: MapSettings, id: string, leave: boolean): void {
    const set = map.set!;
    if (this.sets.has(set, id)) {
      set.except = [...(set.except ?? []).filter((other) => other !== id), ...(leave ? [id] : [])];
    }
    const marks = (map.marks ?? []).filter((mark) => markId(mark) !== id);
    map.marks = leave || this.sets.has(set, id) ? marks : [...marks, { area: id }];
  }

  /** A search result was chosen. */
  protected take(found: Found): void {
    const target: Target =
      'area' in found
        ? { area: found.area }
        : this.placeTarget(
            { lat: found.lat, lon: found.lon },
            found.name,
            this.data.places().find(({ lat, lon }) => lat === found.lat && lon === found.lon)?.id,
          );
    this.choose(target, found.box);
    this.written.set('');
    this.found.set(null);
  }

  protected pressed(pin: Pin): void {
    if (this.idle()) {
      return;
    }
    const view = this.settings().view;
    if (this.marking()) {
      const near = (view.east - view.west) * 0.03;
      const at = this.marks().find((mark) =>
        'area' in mark
          ? this.data.areaAt(pin, countryOf(mark.area) ?? undefined)?.id === mark.area
          : Math.hypot(mark.lat - pin.lat, mark.lon - pin.lon) < near,
      );
      if (at) {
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
      this.choose({ area: area.id });
      return;
    }
    const town = this.townAt(pin);
    // A point of one's own has no name that could be typed.
    if (!town && this.mode() === 'name') {
      return;
    }
    this.choose(
      this.placeTarget(
        town ?? pin,
        town ? this.data.name(town) : this.translate.instant('studio.map.point'),
        town?.id,
      ),
    );
  }

  /** A mark that is a place keeps its id, which what is right for a pin must not have. */
  private placeTarget({ lat, lon }: Pin, name: string, place?: string): Target {
    const target = { lat: round(lat, 4), lon: round(lon, 4), name };
    return this.marking() && place ? { ...target, place } : target;
  }

  /** The largest of the drawn towns at the pin. */
  private townAt({ lat, lon }: Pin) {
    const { view, layers } = this.shown();
    if (!layers.includes('towns') && !layers.includes('capitals')) {
      return undefined;
    }
    const near = (view.east - view.west) * 0.015;
    return this.data
      .places()
      .filter((town) => layers.includes('towns') || town.capital)
      .filter((town) => Math.hypot(town.lat - lat, town.lon - lon) < near)
      .sort((a, b) => b.people - a.people)[0];
  }

  private alike(mark: Target, other: Target): boolean {
    return 'area' in mark
      ? 'area' in other && mark.area === other.area
      : 'lat' in other && mark.lat === round(other.lat, 4) && mark.lon === round(other.lon, 4);
  }

  /** Makes the target right, or marks or unmarks it, and shows it if it is out of sight. */
  private choose(target: Target, found?: View): void {
    this.change((map, ask) => {
      if (ask?.do === 'pin' && !this.marking()) {
        ask.right = target;
      } else {
        const marked = this.sets.expand(map).find((mark) => this.alike(mark, target));
        if (marked) {
          this.remove(map, marked);
          return;
        }
        const id = markId(target);
        if (map.set?.except?.includes(id)) {
          map.set.except = map.set.except.filter((other) => other !== id);
          return;
        }
        const marks = map.marks ?? [];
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

  /** A mark of the set is left out of it; one chosen by itself goes. */
  private remove(map: MapSettings, mark: Target): void {
    const set = map.set;
    const id =
      set?.what === 'capitals' && !('area' in mark)
        ? this.data.places().find((place) => place.id === mark.place)?.country
        : markId(mark);
    if (set && id && this.sets.has(set, id)) {
      set.except = [...new Set([...(set.except ?? []), id])];
    }
    map.marks = (map.marks ?? []).filter((other) => !this.alike(other, mark));
  }

  private reveal(map: MapSettings, target: Target, found: View): void {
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

  protected unmark(mark: Target): void {
    this.change((map) => this.remove(map, mark));
  }

  protected clear(event: Event): void {
    this.change((_, ask) => (ask!.right = null));
    this.start('right', event);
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
    const made = (changed: Partial<MapAsk>) =>
      pinRight(
        { ...ask, right: { lat: 0, lon: 0, name: '-' }, ...changed },
        this.points(),
        this.language() ?? 'en',
      );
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
      // Only a country with regions is named in the map, and only if nothing else was chosen.
      () =>
        this.data.regions(country.id).length > 1 &&
        same(this.settings().view, view) &&
        this.change((map) => {
          map.country = country.id;
          map.layers = [...new Set([...map.layers, 'regions'])];
        }),
      () => undefined,
    );
  }

  /** With clues, a press on a layer makes it come later, and then takes it away. */
  protected toggle(layer: string): void {
    const count = this.design().clues ? stepsOfBlocks(this.design()) : 1;
    this.change((map) => {
      const on = map.layers.includes(layer);
      const step = this.design().clues
        ? nextLayerStep(on, map.layerSteps?.[layer] ?? 1, count)
        : on
          ? null
          : 1;
      const later = { ...map.layerSteps };
      delete later[layer];
      if (step && step > 1) {
        later[layer] = step;
      }
      map.layerSteps = later;
      if (!step) {
        map.layers = map.layers.filter((other) => other !== layer);
        return;
      }
      if (on) {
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

  private change(edit: (map: MapSettings, ask: MapAsk | null) => unknown): void {
    const design = structuredClone(this.design());
    const block = blocks(design).find((block) => block.id === this.blockId())!;
    edit(block.map!, this.asked() ? block.ask! : null);
    this.design.set(design);
  }
}
