import { HttpClient, httpResource } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { REQUEST_TIMEOUT, toProblem } from '../api/problem';
import { MediaFile } from '../quizzes/media/media-api';
import {
  QuestionType,
  Quiz,
  parseQuestionType,
  parseQuestionTypes,
  parseQuiz,
} from '../quizzes/quiz-api';
import { InviteLink, parseLink } from '../invite/invite-link';

/** Registration and administration, see docs/contracts/admin.md. */
export type Mode = 'open' | 'approval' | 'closed';

export interface Overview {
  registration: Mode;
  /** Whether the mode is that of the app on https. */
  online: boolean;
  /** Where players open the app, if that is set up. */
  publicUrl?: string;
  /** Requests for an invite that have no link yet. */
  requests: number;
  /** Bytes of everyone's files, and the most there may be. */
  used: number;
  max: number;
  /** In by one's own login, as an administrator by the account's mark. */
  ownLogin?: boolean;
  /** MeTube is set up, so links can be turned on. */
  metube?: boolean;
}

/** What `/api/admin/metube` says, see docs/contracts/links.md. */
export interface MeTube {
  on: boolean;
  /** Missing if MeTube does not answer now. */
  version?: string;
  /** It did not delete a file it was told to. */
  keepsFiles?: boolean;
}

/** A request for an invite, or an invite: it is a request until it has a link. */
export interface Invite {
  id: string;
  /** Missing if the administrator made the invite without one. */
  email?: string;
  /** Missing if the administrator made it. */
  requestedAt?: string;
  /** Missing until it has a link. */
  expiresAt?: string;
  /** The id of the user who made it; missing for the others. */
  from?: string;
}

/** A question type as the administrator sees it. */
export interface AdminType extends Omit<QuestionType, 'own'> {
  builtIn: boolean;
  /** The id of the user who made it, if there is one. */
  maker?: string;
}

export interface User {
  id: string;
  /** Missing, with `registeredAt`, when the login service no longer has the user. */
  username?: string;
  registeredAt?: string;
  /** False for one who registered but has not logged in with a valid invite. */
  account: boolean;
  email?: string;
  quizzes: number;
  files: number;
  bytes: number;
  /** How many more invites the user can make. */
  invitesLeft?: number;
  administrator?: boolean;
}

export interface OwnedQuiz {
  id: string;
  title: string;
  questions: number;
  updatedAt: string;
}

export interface UserDetail extends Omit<User, 'quizzes' | 'files'> {
  locked: boolean;
  quizzes: OwnedQuiz[];
  files: MediaFile[];
}

export interface AdminProblem {
  /** Translation key of the text to show. */
  key: string;
  code?: string;
  /** The request may have been carried out although it failed. */
  outcomeUnknown: boolean;
}

/** The codes that only these paths answer with, or that mean something else here. */
const OWN_TEXTS: Record<string, string> = {
  wrong_password: 'admin.errors.wrongPassword',
  too_many_attempts: 'admin.errors.tooManyAttempts',
  user_not_found: 'admin.errors.userGone',
  invite_exists: 'admin.errors.inviteExists',
  invite_not_found: 'admin.errors.inviteGone',
};

export function adminProblem(error: unknown): AdminProblem {
  const code = (error as { error?: { code?: unknown } } | null)?.error?.code;
  if (typeof code === 'string' && Object.hasOwn(OWN_TEXTS, code)) {
    return { key: OWN_TEXTS[code], code, outcomeUnknown: false };
  }
  const { key, outcomeUnknown } = toProblem(error);
  return { key, code: typeof code === 'string' ? code : undefined, outcomeUnknown };
}

const URL = '/api/admin';
const OPTIONS = { timeout: REQUEST_TIMEOUT };
/** The most ids that `removeInvites` takes. */
export const MAX_REMOVED = 100;

function parseMeTube(body: unknown): MeTube {
  if (typeof (body as Partial<MeTube> | null)?.on !== 'boolean') {
    throw new Error('Unexpected response from /api/admin/metube');
  }
  return body as MeTube;
}

/** No request is ever sent again by itself. */
@Service()
export class AdminApi {
  private readonly http = inject(HttpClient);

  overview(): Observable<Overview> {
    return this.get<Partial<Overview>>(`${URL}/overview`).pipe(
      map((body) => {
        if (typeof body?.registration !== 'string') {
          throw new Error('Unexpected response from /api/admin/overview');
        }
        return body as Overview;
      }),
    );
  }

  logIn(username: string, password: string): Observable<unknown> {
    return this.http.post(`${URL}/login`, { username, password }, OPTIONS);
  }

  logOut(): Observable<unknown> {
    return this.http.post(`${URL}/logout`, null, OPTIONS);
  }

  /** Call from an injection context. `again` asks anew each time it changes. */
  metube(again: () => unknown) {
    return httpResource<MeTube>(
      () => {
        again();
        return { url: `${URL}/metube`, ...OPTIONS };
      },
      { parse: parseMeTube },
    );
  }

  setMetube(on: boolean): Observable<unknown> {
    return this.http.put(`${URL}/metube`, { on }, OPTIONS);
  }

  setMode(mode: Mode): Observable<unknown> {
    return this.http.put(`${URL}/registration`, { mode }, OPTIONS);
  }

  invites(): Observable<Invite[]> {
    return this.get<{ invites?: unknown }>(`${URL}/invites`).pipe(
      map((body) => {
        if (!Array.isArray(body?.invites)) {
          throw new Error('Unexpected response from /api/admin/invites');
        }
        return body.invites as Invite[];
      }),
    );
  }

  makeInvite(email: string): Observable<InviteLink> {
    const body = email ? { email } : {};
    return this.http.post(`${URL}/invites`, body, OPTIONS).pipe(map(parseLink));
  }

  /** Approves a request, or replaces an invite's link. */
  newLink(id: string): Observable<InviteLink> {
    const url = `${URL}/invites/${encodeURIComponent(id)}/link`;
    return this.http.post(url, null, OPTIONS).pipe(map(parseLink));
  }

  /** Refuses requests and cancels invites. */
  removeInvites(ids: string[]): Observable<unknown> {
    return this.http.post(`${URL}/invites/remove`, { ids }, OPTIONS);
  }

  users(): Observable<User[]> {
    return this.get<{ users?: unknown }>(`${URL}/users`).pipe(
      map((body) => {
        if (!Array.isArray(body?.users)) {
          throw new Error('Unexpected response from /api/admin/users');
        }
        return body.users as User[];
      }),
    );
  }

  user(id: string): Observable<UserDetail> {
    return this.get<UserDetail>(this.userUrl(id));
  }

  resetPassword(id: string): Observable<string> {
    const url = `${this.userUrl(id)}/password`;
    return this.http.post<{ password?: unknown }>(url, null, OPTIONS).pipe(
      map((body) => {
        if (typeof body?.password !== 'string') {
          throw new Error('Unexpected response to a password reset');
        }
        return body.password;
      }),
    );
  }

  unlock(id: string): Observable<unknown> {
    return this.http.post(`${this.userUrl(id)}/unlock`, null, OPTIONS);
  }

  setInvites(id: string, left: number): Observable<unknown> {
    return this.http.put(`${this.userUrl(id)}/invites`, { left }, OPTIONS);
  }

  setAdministrator(id: string, administrator: boolean): Observable<unknown> {
    return this.http.put(`${this.userUrl(id)}/administrator`, { administrator }, OPTIONS);
  }

  delete(id: string): Observable<unknown> {
    return this.http.delete(this.userUrl(id), OPTIONS);
  }

  quiz(id: string): Observable<Quiz> {
    return this.get<unknown>(`${URL}/quizzes/${encodeURIComponent(id)}`).pipe(map(parseQuiz));
  }

  deleteQuiz(id: string): Observable<unknown> {
    return this.http.delete(`${URL}/quizzes/${encodeURIComponent(id)}`, OPTIONS);
  }

  deleteFile(file: string): Observable<unknown> {
    return this.http.delete(`${URL}/media/${encodeURIComponent(file)}`, OPTIONS);
  }

  questionTypes(): Observable<AdminType[]> {
    return this.get<unknown>(`${URL}/question-types`).pipe(
      map((body) => parseQuestionTypes(body) as unknown as AdminType[]),
    );
  }

  changeType(id: string, change: { name: string } | { hidden: boolean }): Observable<AdminType> {
    const url = `${URL}/question-types/${encodeURIComponent(id)}`;
    return this.http
      .patch(url, change, OPTIONS)
      .pipe(map((body) => parseQuestionType(body) as unknown as AdminType));
  }

  deleteType(id: string): Observable<unknown> {
    return this.http.delete(`${URL}/question-types/${encodeURIComponent(id)}`, OPTIONS);
  }

  private userUrl(id: string): string {
    return `${URL}/users/${encodeURIComponent(id)}`;
  }

  private get<T>(url: string): Observable<T> {
    return this.http.get<T>(url, OPTIONS);
  }
}
