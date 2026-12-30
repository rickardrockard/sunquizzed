import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { Area, Found, Pin } from './map';
import { ListItem } from './suggest';
import { Shape, Topology, areaShapes, inside, isletRings, lines } from './shapes';

/** The files are large, and a phone may be slow. */
const TIMEOUT = 30_000;

export interface Place {
  sv: string;
  en: string;
  country: string;
  lon: number;
  lat: number;
  /** Thousands of people. */
  people: number;
  capital: boolean;
  id: string;
}

export interface Water {
  rivers: Float32Array[];
  lakes: Float32Array[];
}

type PlaceRow = [string, string, string, number, number, number, number, string?];
/** Of the facts about countries, what typing needs. */
type Facts = Record<string, { also?: string[]; capitalAlso?: string[] }>;
type RegionName = [id: string, sv: string, en: string];

/** A region's country is what is before the dash of its id; null for a country. */
export const countryOf = (area: string) => (area.includes('-') ? area.split('-')[0] : null);

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The map's files. Each is fetched once; a fetch that failed is made again when asked for. */
@Service()
export class MapData {
  private readonly http = inject(HttpClient);
  private readonly translate = inject(TranslateService);
  private readonly fetches = new Map<string, Promise<unknown>>();
  private countryShapes: Shape[] = [];
  private isletList: Float32Array[] = [];
  private readonly regionShapes = new Map<string, Shape[]>();
  private placeList: Place[] = [];
  private waterLines: Water | null = null;
  private names: RegionName[] = [];
  /** The countries that have a file of regions. */
  private divided = new Set<string>();
  private facts: Facts = {};
  private readonly placesById = new Map<string, Place>();

  /** The countries, and with `country` its regions. */
  async load(country?: string): Promise<void> {
    await Promise.all([
      this.once('countries.json', (file: Topology) => {
        this.countryShapes = areaShapes(file);
        this.isletList = isletRings(file);
      }),
      country &&
        this.once(
          `regions/${country}.json`,
          (file: Topology) => this.regionShapes.set(country, areaShapes(file)),
          () => this.undivided(country),
        ),
    ]);
  }

  loadPlaces(): Promise<void> {
    return this.once('places.json', (rows: PlaceRow[]) => {
      this.placeList = rows.map(([sv, en, country, lon, lat, people, capital, id]) => ({
        sv,
        en,
        country,
        lon,
        lat,
        people,
        capital: !!capital,
        id: id ?? '',
      }));
      for (const place of this.placeList) {
        this.placesById.set(place.id, place);
      }
    });
  }

  loadWater(): Promise<void> {
    return this.once('water.json', (file: Topology) => {
      this.waterLines = { rivers: lines(file, 'rivers'), lakes: lines(file, 'lakes') };
    });
  }

  loadRegionNames(): Promise<void> {
    return this.once('regions.json', (names: RegionName[]) => {
      this.divided = new Set(names.map(([id]) => countryOf(id)!));
      this.names = names.filter(([, sv, en]) => sv && en);
    });
  }

  /** Other names of the countries. Without them, their names in both languages still do. */
  loadFacts(): Promise<void> {
    return this.once(
      'facts.json',
      (facts: Facts) => {
        this.facts = facts;
      },
      () => Promise.resolve(true),
    );
  }

  /**
   * The entries of the lists named: `countries`, `places` or `regions/<country id>`, once loaded.
   * Places of one name in one country look alike, so only one of them is listed: the one in
   * `marked`, or else the largest.
   */
  async items(lists: string[], marked: string[] = []): Promise<ListItem[]> {
    const found = await Promise.all(
      lists.map(async (list): Promise<ListItem[]> => {
        if (list === 'countries') {
          await Promise.all([this.load(), this.loadFacts()]);
          return this.countryShapes.map((shape) => this.item(shape, this.facts[shape.id]?.also));
        }
        if (list === 'places') {
          await Promise.all([this.load(), this.loadPlaces(), this.loadFacts()]);
          return this.listed(marked).map((place) => {
            const country = this.shape(place.country);
            const where = country && this.name(country);
            const also = place.capital ? this.facts[place.country]?.capitalAlso : [];
            return { ...this.item(place, also), where, capital: place.capital };
          });
        }
        await this.loadRegionNames();
        const country = list.slice('regions/'.length);
        return this.names
          .filter(([id]) => countryOf(id) === country)
          .map(([id, sv, en]) => this.item({ id, sv, en }));
      }),
    );
    return found.flat();
  }

  private listed(marked: string[]): Place[] {
    const alike = new Map<string, Place[]>();
    for (const place of this.placeList) {
      const key = `${this.name(place)}|${place.country}`;
      alike.set(key, [...(alike.get(key) ?? []), place]);
    }
    return [...alike.values()].flatMap((places) => {
      const asked = places.filter((place) => marked.includes(place.id));
      return asked.length
        ? asked
        : [places.reduce((most, place) => (place.people > most.people ? place : most))];
    });
  }

  /** The name of a country, a region or a place, of those loaded. */
  nameOf(id: string): string {
    const named = this.shape(id) ?? this.placesById.get(id);
    return named ? this.name(named) : '';
  }

  /** Where a country, a region or a place is, of those loaded. */
  position(id: string): Pin | null {
    const shape = this.shape(id);
    if (shape) {
      return { lon: shape.at[0], lat: shape.at[1] };
    }
    const place = this.placesById.get(id);
    return place ? { lon: place.lon, lat: place.lat } : null;
  }

  private item(
    { id, sv, en }: { id: string; sv: string; en: string },
    also: string[] = [],
  ): ListItem {
    const name = this.name({ sv, en });
    const other = name === sv ? en : sv;
    return { id, name, also: other && other !== name ? [other, ...also] : also };
  }

  countries(): Shape[] {
    return this.countryShapes;
  }

  /** The islands of the countries that are drawn as a line around them. */
  islets(): Float32Array[] {
    return this.isletList;
  }

  regions(country: string): Shape[] {
    return this.regionShapes.get(country) ?? [];
  }

  /** A country or a region, of those loaded. */
  shape(area: string): Shape | undefined {
    const country = countryOf(area);
    return (country ? this.regions(country) : this.countryShapes).find(({ id }) => id === area);
  }

  places(): Place[] {
    return this.placeList;
  }

  water(): Water | null {
    return this.waterLines;
  }

  regionNames(): RegionName[] {
    return this.names;
  }

  /** In the app's language. A few regions have no name, which is then ''. */
  name(named: { sv: string; en: string }): string {
    return (this.translate.currentLang() === 'sv' ? named.sv : named.en) ?? '';
  }

  /** The country at the pin, or with `country` that country's region. Null before `load`. */
  areaAt(pin: Pin, country?: string): Area | null {
    const shape = (country ? this.regions(country) : this.countryShapes).find((shape) =>
      inside(shape, pin),
    );
    return shape ? this.area(shape) : null;
  }

  /** The countries. Empty before `load`. */
  areas(): Area[] {
    return this.countryShapes.map((shape) => this.area(shape));
  }

  /** Countries, regions and places by name, best first; with `country`, only those in it. */
  async search(text: string, country?: string): Promise<Found[]> {
    const sought = plain(text);
    if (!sought) {
      return [];
    }
    await Promise.all([this.load(country), this.loadPlaces(), this.loadRegionNames()]);
    const rank = (named: { sv: string; en: string }) => {
      const name = plain(this.name(named));
      return name === sought
        ? 3
        : name.startsWith(sought)
          ? 2
          : ` ${name}`.includes(` ${sought}`)
            ? 1
            : 0;
    };
    const hits: { rank: number; weight: number; found: () => Promise<Found> }[] = [];
    const within = (id: string) => {
      const shape = this.shape(id);
      return shape ? this.name(shape) : null;
    };
    for (const shape of country ? [] : this.countryShapes) {
      hits.push({
        rank: rank(shape),
        weight: 1e9 - shape.rank,
        found: async () => ({ ...this.area(shape), area: shape.id, within: null }),
      });
    }
    for (const [id, sv, en] of this.names) {
      const of = countryOf(id)!;
      if (!country || of === country) {
        hits.push({
          rank: rank({ sv, en }),
          weight: 1e4,
          found: async () => {
            await this.load(of);
            return { ...this.area(this.shape(id)!), area: id, within: within(of) };
          },
        });
      }
    }
    for (const place of this.placeList) {
      if (!country || place.country === country) {
        hits.push({
          rank: rank(place),
          weight: place.people + (place.capital ? 1e5 : 0),
          found: async () => ({
            lat: place.lat,
            lon: place.lon,
            name: this.name(place),
            box: {
              west: Math.max(-180, place.lon - 1),
              south: Math.max(-85, place.lat - 1),
              east: Math.min(180, place.lon + 1),
              north: Math.min(85, place.lat + 1),
            },
            within: within(place.country),
          }),
        });
      }
    }
    const best = hits
      .filter((hit) => hit.rank)
      .sort((a, b) => b.rank - a.rank || b.weight - a.weight)
      .slice(0, 8);
    return Promise.all(best.map((hit) => hit.found()));
  }

  private area(shape: Shape): Area {
    return { id: shape.id, name: this.name(shape), box: shape.view };
  }

  /** A country with less than two regions has no file of them. */
  private async undivided(country: string): Promise<boolean> {
    await this.loadRegionNames();
    return !this.divided.has(country);
  }

  /** `mayMiss` says whether a file that is not there is meant not to be. */
  private once<T>(
    file: string,
    keep: (body: T) => unknown,
    mayMiss?: () => Promise<boolean>,
  ): Promise<void> {
    let fetch = this.fetches.get(file);
    if (!fetch) {
      const get = async (version: string) => {
        const url = `/api/map/${version}/${file}`;
        await firstValueFrom(this.http.get<T>(url, { timeout: TIMEOUT })).then(keep);
      };
      fetch = this.version()
        .then(async (version) => {
          try {
            await get(version);
          } catch (error) {
            if ((error as { status?: number }).status !== 404) {
              throw error;
            }
            // An upgrade may have changed the map files under an open page.
            this.fetches.delete('version');
            const latest = await this.version();
            if (latest !== version) {
              await get(latest);
            } else if (!(await mayMiss?.())) {
              throw error;
            }
          }
        })
        .catch((error: unknown) => {
          this.fetches.delete(file);
          // A new version of the app has another map: asked for again the next time.
          this.fetches.delete('version');
          throw error;
        });
      this.fetches.set(file, fetch);
    }
    return fetch as Promise<void>;
  }

  private version(): Promise<string> {
    let version = this.fetches.get('version') as Promise<string> | undefined;
    if (!version) {
      version = firstValueFrom(
        this.http.get<{ mapVersion: string }>('/api/info', { timeout: TIMEOUT }),
      ).then((info) => info.mapVersion);
      version.catch(() => this.fetches.delete('version'));
      this.fetches.set('version', version);
    }
    return version;
  }
}
