import { HttpClient } from '@angular/common/http';
import { DestroyRef, Service, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { REQUEST_TIMEOUT } from '../../api/problem';
import { MediaFile } from './media-api';

/** A sound or video being fetched from a link, see docs/contracts/links.md. */
export interface LinkFetch {
  id: string;
  as: 'sound' | 'video';
  state: 'waiting' | 'fetching' | 'saving' | 'done' | 'failed';
  /** While fetching; missing while not known. */
  percent?: number;
  /** Missing until known. */
  title?: string;
  seconds?: number;
  /** Of a done one. */
  file?: MediaFile;
  /** Of a failed one; with `link_too_long` also `max`, the seconds that fit. */
  code?: string;
  max?: number;
}

export interface LinkRequest {
  url: string;
  as: 'sound' | 'video';
  /** Only this piece, in seconds; both or neither. */
  from?: number;
  to?: number;
}

export const underWay = ({ state }: LinkFetch) => state !== 'done' && state !== 'failed';

const URL = '/api/media/links';
/** How often it is asked how far a fetch has come. */
const EVERY = 1000;
const OPTIONS = { timeout: REQUEST_TIMEOUT };

/**
 * The host's own fetches, asked for while something shows them and one is under way. The server
 * carries them on whether the page is there or not.
 */
@Service()
export class LinkFetches {
  private readonly http = inject(HttpClient);
  private asking: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private watchers = 0;

  /** Null until the server has said. */
  readonly list = signal<LinkFetch[] | null>(null);
  /** Why it could not be asked the last time. */
  readonly lost = signal<unknown>(null);
  /** A fetch was refused as links are turned off: no block offers one. */
  readonly off = signal(false);
  /** The fetches that some part of the page shows as its own. */
  readonly claimed = signal<ReadonlySet<string>>(new Set());

  /** Keeps the list up to date for as long as the caller lives. */
  watch(caller: DestroyRef): void {
    if (this.watchers++ === 0) {
      // Asked anew: they may be turned on again.
      this.off.set(false);
      this.refresh();
    }
    caller.onDestroy(() => {
      if (--this.watchers === 0) {
        this.stop();
      }
    });
  }

  start(body: LinkRequest) {
    return this.http.post<LinkFetch>(URL, body, OPTIONS);
  }

  /** A new one, as the server answered. */
  add(fetch: LinkFetch): void {
    this.list.update((list) => [fetch, ...(list ?? []).filter(({ id }) => id !== fetch.id)]);
    this.refresh();
  }

  /** Stops one, or takes a finished one off the list; its file stays. */
  remove(id: string) {
    return this.http.delete(`${URL}/${encodeURIComponent(id)}`, OPTIONS);
  }

  removed(id: string): void {
    this.list.update((list) => list?.filter((fetch) => fetch.id !== id) ?? null);
    this.refresh();
  }

  claim(id: string, mine: boolean): void {
    this.claimed.update((claimed) => {
      const next = new Set(claimed);
      if (mine) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  /** Now, and again as long as there is something to follow. An older answer is not waited for. */
  refresh(): void {
    this.stop();
    if (this.watchers === 0) {
      return;
    }
    this.asking = this.http.get<{ links?: unknown }>(URL, OPTIONS).subscribe({
      next: (body) => {
        if (!Array.isArray(body?.links)) {
          this.lost.set(new Error('Unexpected response from /api/media/links'));
          this.again();
          return;
        }
        this.lost.set(null);
        this.list.set(body.links as LinkFetch[]);
        if (this.list()!.some(underWay)) {
          this.again();
        }
      },
      error: (error: unknown) => {
        this.lost.set(error);
        this.again();
      },
    });
  }

  private again(): void {
    this.timer = setTimeout(() => this.refresh(), EVERY);
  }

  private stop(): void {
    this.asking?.unsubscribe();
    clearTimeout(this.timer);
  }
}
