import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT } from '../api/problem';
import { InviteLink, parseLink } from '../invite/invite-link';

/** A user's own invites that still work, see docs/contracts/admin.md. */
export interface OwnInvites {
  /** How many more can be made. */
  left: number;
  publicUrl?: string;
  invites: { id: string; expiresAt: string }[];
}

const URL = '/api/invites';
const OPTIONS = { timeout: REQUEST_TIMEOUT };

/** No request is ever sent again by itself. */
@Service()
export class InvitesApi {
  private readonly http = inject(HttpClient);

  list(): Observable<OwnInvites> {
    return this.http.get<Partial<OwnInvites> | null>(URL, OPTIONS).pipe(
      map((body) => {
        if (typeof body?.left !== 'number' || !Array.isArray(body.invites)) {
          throw new Error('Unexpected response from /api/invites');
        }
        return body as OwnInvites;
      }),
    );
  }

  make(): Observable<InviteLink> {
    return this.http.post(URL, null, OPTIONS).pipe(map(parseLink));
  }

  cancel(id: string): Observable<unknown> {
    return this.http.delete(`${URL}/${encodeURIComponent(id)}`, OPTIONS);
  }
}
