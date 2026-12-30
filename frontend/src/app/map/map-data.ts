import { Service } from '@angular/core';
import { Area, Found, Pin } from './map';

/** The map's files. Each is fetched once; a fetch that failed is made again when asked for. */
@Service()
export class MapData {
  /** The countries, and with `country` its regions. */
  load(country?: string): Promise<void> {
    return Promise.reject(new Error(`Not there yet: ${country}`));
  }

  /** The country at the pin, or with `country` that country's region. Null before `load`. */
  areaAt(pin: Pin, country?: string): Area | null {
    void [pin, country];
    return null;
  }

  /** The countries. Empty before `load`. */
  areas(): Area[] {
    return [];
  }

  /** Countries, regions and places by name, best first; with `country`, only those in it. */
  search(text: string, country?: string): Promise<Found[]> {
    void [text, country];
    return Promise.resolve([]);
  }
}
