import { HttpClient, HttpEvent, httpResource } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { REQUEST_TIMEOUT } from '../../api/problem';

export type MediaKind = 'image' | 'sound' | 'video';

/** One of the user's uploaded files, see "Media" in docs/contracts/authoring.md. */
export interface MediaFile {
  /** The name the server gave it, which is also where it is: `/media/{file}`. */
  file: string;
  /** The name it had when it was uploaded. */
  name: string;
  bytes: number;
  width?: number;
  height?: number;
  /** A question or a running game uses it, so it cannot be deleted. */
  inUse: boolean;
  /** Empty while only a running game uses it. */
  quizzes: { id: string; title: string }[];
}

/** The most bytes a file of each kind may have, as it is sent. */
export type Limits = Record<MediaKind, number>;

export interface MediaList {
  files: MediaFile[];
  /** Bytes of everyone's files, and the most there may be. */
  used: number;
  max: number;
  /** Likewise of the user's own files. An older server does not say. */
  ownUsed?: number;
  ownMax?: number;
  limits: Limits;
  /** Whether a link can be given, see docs/contracts/links.md. */
  links?: boolean;
}

const URL = '/api/media';

/** What the server's name of a file says that it is. */
export function kindOf(file: string): MediaKind | 'flag' {
  // Only the flags that come with the app end in .webp; none of them is among one's own files.
  return file.endsWith('.webp')
    ? 'flag'
    : file.endsWith('.jpg')
      ? 'image'
      : file.endsWith('.mp4')
        ? 'video'
        : 'sound';
}

export function mediaUrl(file: string): string {
  return `/media/${encodeURIComponent(file)}`;
}

/** A size as people write it, with the same MB as the server's limits. */
export function formatBytes(bytes: number, language: string): string {
  const [unit, size] =
    bytes >= 1024 ** 3
      ? ['gigabyte', 1024 ** 3]
      : bytes >= 1024 ** 2
        ? ['megabyte', 1024 ** 2]
        : ['kilobyte', 1024];
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit: unit as string,
    maximumFractionDigits: unit === 'kilobyte' ? 0 : 1,
  }).format(bytes / (size as number));
}

@Service()
export class MediaApi {
  private readonly http = inject(HttpClient);

  /** Call from an injection context. */
  list() {
    return httpResource<MediaList>(() => ({ url: URL, timeout: REQUEST_TIMEOUT }), {
      parse: parseList,
    });
  }

  /** No time limit: a video takes long on a slow line, and the host can cancel. */
  upload(name: string, body: Blob): Observable<HttpEvent<MediaFile>> {
    return this.http.post<MediaFile>(URL, body, {
      params: { name },
      headers: { 'Content-Type': 'application/octet-stream' },
      observe: 'events',
      reportUploadProgress: true,
    });
  }

  delete(file: string): Observable<unknown> {
    return this.http.delete(`${URL}/${encodeURIComponent(file)}`, { timeout: REQUEST_TIMEOUT });
  }
}

function parseList(body: unknown): MediaList {
  const list = body as Partial<MediaList> | null;
  if (!Array.isArray(list?.files) || typeof list.used !== 'number' || !list.limits) {
    throw new Error('Unexpected response from /api/media');
  }
  return list as MediaList;
}
