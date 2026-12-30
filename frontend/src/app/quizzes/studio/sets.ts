import { HttpClient } from '@angular/common/http';
import { Service, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { REQUEST_TIMEOUT } from '../../api/problem';
import { Target, markId } from '../../map/map';
import { MapData } from '../../map/map-data';
import { MapSet, MapSettings } from './model';

/** What `facts.json` says about a country (scripts/map/README.md). */
export interface Fact {
  continents?: string[];
  sides?: string[];
  state?: boolean;
  island?: boolean;
}

export const CONTINENTS = [
  'africa',
  'asia',
  'europe',
  'north-america',
  'south-america',
  'oceania',
  'world',
];

/** What a set of a map stands for, as the server expands it when a game starts. */
@Service()
export class Sets {
  private readonly http = inject(HttpClient);
  private readonly data = inject(MapData);
  private readonly language = inject(TranslateService).currentLang;

  private readonly facts = signal<Record<string, Fact> | null>(null);
  private fetched?: Promise<void>;
  /** Counts up as files arrive, so that what was read from them is read again. */
  private readonly arrived = signal(0);

  /** Fetches what a set needs; without a set, what the choice of one needs. */
  async load(set?: MapSet): Promise<void> {
    await Promise.all([
      this.data.load(set?.what === 'regions' ? set.of : undefined),
      this.data.loadRegionNames(),
      set?.what === 'capitals' ? this.data.loadPlaces() : null,
      set ? this.loadFacts() : null,
    ]);
    this.arrived.update((count) => count + 1);
  }

  /** Once; a fetch that failed is made again when asked for. */
  private loadFacts(): Promise<void> {
    this.fetched ??= this.fetchFacts().catch((error: unknown) => {
      this.fetched = undefined;
      throw error;
    });
    return this.fetched;
  }

  private async fetchFacts(): Promise<void> {
    const get = <T>(url: string) =>
      firstValueFrom(this.http.get<T>(url, { timeout: REQUEST_TIMEOUT }));
    const { mapVersion } = await get<{ mapVersion: string }>('/api/info');
    this.facts.set(await get(`/api/map/${mapVersion}/facts.json`));
  }

  /** The countries that have regions. */
  divided(): string[] {
    this.arrived();
    return [...new Set(this.data.regionNames().map(([id]) => id.split('-')[0]))];
  }

  private member(id: string, { of, islands }: MapSet): boolean {
    const fact = this.facts()![id];
    return (
      !!fact.state &&
      (!!islands || !fact.island) &&
      (of === 'world' || !!fact.continents?.includes(of))
    );
  }

  /** The countries that lie on two continents, one of which is the set's. */
  sides(set: MapSet): string[] {
    this.arrived();
    const facts = this.facts();
    return facts && set.what !== 'regions'
      ? Object.keys(facts).filter((id) => facts[id].state && facts[id].sides?.includes(set.of))
      : [];
  }

  /** Whether the set has the country or region by itself, without what is left out. */
  has(set: MapSet, id: string): boolean {
    this.arrived();
    if (set.what === 'regions') {
      return id.startsWith(`${set.of}-`);
    }
    return !!this.facts()?.[id] && this.member(id, set);
  }

  /** The marks of a set, none until its files are there. */
  private members(set: MapSet): Target[] {
    const except = new Set(set.except);
    if (set.what === 'regions') {
      return this.data
        .regions(set.of)
        .filter(({ id }) => !except.has(id))
        .map(({ id }) => ({ area: id }));
    }
    const ids = Object.keys(this.facts() ?? {})
      .filter((id) => this.member(id, set) && !except.has(id))
      .sort();
    if (set.what === 'countries') {
      return ids.map((area) => ({ area }));
    }
    const capitals = new Map(
      this.data
        .places()
        .filter((place) => place.capital)
        .map((place) => [place.country, place]),
    );
    return ids.flatMap((id) => {
      const place = capitals.get(id);
      return place
        ? [{ lat: place.lat, lon: place.lon, name: this.data.name(place), place: place.id }]
        : [];
    });
  }

  /** All that is marked on a map: the set's, and those chosen one by one, each once. */
  expand(map: MapSettings): Target[] {
    this.arrived();
    this.language();
    if (!map.set) {
      return map.marks ?? [];
    }
    const marks = new Map(
      [...this.members(map.set), ...(map.marks ?? [])].map((mark) => [markId(mark), mark]),
    );
    return [...marks.values()];
  }
}
