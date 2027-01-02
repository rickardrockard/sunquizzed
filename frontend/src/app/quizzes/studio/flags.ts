import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { REQUEST_TIMEOUT } from '../../api/problem';
import { MapData } from '../../map/map-data';
import { ListItem } from '../../map/suggest';
import { mediaUrl } from '../media/media-api';

/** One of the flags that come with the app, see "Flags" in docs/contracts/studio.md. */
export interface Flag {
  country: string;
  file: string;
  width: number;
  height: number;
}

/** The flags as the host picks among them: by country, in the app's language. */
export interface FlagList {
  /** For the suggestions: a country's names, and its flag. */
  items: ListItem[];
  /** By country. */
  flags: Map<string, Flag>;
}

/**
 * The flags there are, and their countries' names. For the studio and the quiz's page, the host's
 * own: it says which flag is which, which no page that a player sees may do.
 */
@Service()
export class Flags {
  private readonly http = inject(HttpClient);
  private readonly maps = inject(MapData);
  private fetched: Promise<Flag[]> | null = null;

  /** Fetched once; after a failure, again. */
  async load(): Promise<FlagList> {
    this.fetched ??= firstValueFrom(
      this.http.get<{ flags: Flag[] }>('/api/flags', { timeout: REQUEST_TIMEOUT }),
    )
      .then((body) => body.flags)
      .catch((error: unknown) => {
        this.fetched = null;
        throw error;
      });
    const [all, countries] = await Promise.all([this.fetched, this.maps.items(['countries'])]);
    const flags = new Map(all.map((flag) => [flag.country, flag]));
    const items = countries.flatMap((country) => {
      const flag = flags.get(country.id);
      return flag ? [{ ...country, image: mediaUrl(flag.file) }] : [];
    });
    return { items, flags };
  }
}
