import { HttpClient, httpResource } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { shareUrl } from '../share/share-api';

export interface Share {
  id: string;
  title: string;
  quizId: string;
  /** The quiz has changed since: the link still plays it as it was. */
  changed: boolean;
  open: boolean;
  createdAt: string;
  runs: number;
  finished: number;
}

export interface Shares {
  shares: Share[];
  /** The address that players are told, if the server has one. */
  publicUrl?: string;
}

const options = { timeout: REQUEST_TIMEOUT };

/** What the owner of a shared quiz may do, see "Sharing by a link" in docs/contracts/alone.md. */
@Service()
export class SharesApi {
  private readonly http = inject(HttpClient);

  /** Call from an injection context; `generation` fetches it anew. */
  list(generation: () => number) {
    return httpResource<Shares>(() => {
      generation();
      return { url: '/api/shares', ...options };
    });
  }

  create(quizId: string): Observable<Share> {
    return this.http.post<Share>('/api/shares', { quizId }, options);
  }

  setOpen(id: string, open: boolean): Observable<Share> {
    return this.http.patch<Share>(shareUrl(id), { open }, options);
  }

  remove(id: string): Observable<unknown> {
    return this.http.delete(shareUrl(id), options);
  }

  removeRun(id: string, number: number): Observable<unknown> {
    return this.http.delete(`${shareUrl(id)}/runs/${number}`, options);
  }
}
