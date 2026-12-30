import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import {
  Injectable,
  Injector,
  OnDestroy,
  computed,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { Subscription, from, map, of, retry, switchMap, throwError, timer } from 'rxjs';
import { toProblem } from '../../api/problem';
import { Limits, MediaApi, MediaFile, MediaKind, formatBytes } from './media-api';
import { Pictures } from './pictures';

/** Why a file was not uploaded: the text that says what to do. */
export interface UploadFault {
  key: string;
  /** For a file that is too large: its size and the limit, in bytes. */
  size?: number;
  limit?: number;
  /** The login has ended. */
  login?: boolean;
}

export interface UploadState {
  file: File;
  phase: 'shrinking' | 'sending' | 'checking' | 'failed';
  /** How much has been sent. */
  percent: number;
  fault?: UploadFault;
}

/**
 * How often an upload is sent again while the server takes no more at once, and the longest the
 * first wait is, in milliseconds. Each later wait is that much longer: 1, 2, 3, 4 and 5 s at most.
 */
const BUSY_TRIES = 5;
const BUSY_WAIT = 1000;

/** The limit that a proxy set up for earlier versions has: 20 MB. */
const OLD_PROXY_LIMIT = 20 * 1024 ** 2;

/** The most content blocks a question has, and so the most uploads at once. */
const MAX_SLOTS = 10;

/**
 * The files being uploaded for the question that is open, one for each place in it that holds a
 * file. They belong to the editor and not to the question's form, so that they go on when the type
 * of the question changes.
 */
@Injectable()
export class Uploads implements OnDestroy {
  private readonly slots: Upload[];

  constructor() {
    const injector = inject(Injector);
    this.slots = Array.from({ length: MAX_SLOTS }, () =>
      runInInjectionContext(injector, () => new Upload()),
    );
  }

  /** The upload of the content block at `index`. */
  of(index: number): Upload {
    return this.slots[index];
  }

  readonly busy = computed(() => this.slots.some((slot) => slot.busy()));

  reset(): void {
    this.slots.forEach((slot) => slot.reset());
  }

  ngOnDestroy(): void {
    this.slots.forEach((slot) => slot.stop());
  }
}

/** The one file being uploaded for one place in a question. */
export class Upload {
  private readonly api = inject(MediaApi);
  private readonly pictures = inject(Pictures);
  private readonly current = signal<UploadState | null>(null);
  private readonly done = signal<MediaFile | null>(null);
  private subscription?: Subscription;
  private limits?: Limits;

  readonly state = this.current.asReadonly();
  /** The uploaded file, until the question has taken it. */
  readonly result = this.done.asReadonly();
  readonly busy = computed(() => {
    const state = this.current();
    return state !== null && state.phase !== 'failed';
  });

  start(file: File, limits: Limits | undefined): void {
    this.reset();
    this.limits = limits;
    const kind = kindFor(file);
    const update = (change: Partial<UploadState>) =>
      this.current.update((state) => state && { ...state, ...change });
    const fail = (fault: UploadFault) => update({ phase: 'failed', fault });
    this.current.set({
      file,
      phase: kind === 'image' ? 'shrinking' : 'sending',
      percent: 0,
    });
    // Before anything is sent: a large video would take long to be refused.
    const limit = kind && kind !== 'image' ? limits?.[kind] : undefined;
    if (limit !== undefined && file.size > limit) {
      fail({ key: 'editor.media.tooLarge', size: file.size, limit });
      return;
    }
    let unreadable = false;
    const body =
      kind === 'image'
        ? from(
            this.pictures.shrink(file).catch((error: unknown) => {
              unreadable = true;
              throw error;
            }),
          )
        : of<Blob>(file);
    this.subscription = body
      .pipe(
        map((blob) => {
          update({ phase: 'sending' });
          return blob;
        }),
        switchMap((blob) =>
          this.api.upload(file.name, blob).pipe(
            retry({
              count: BUSY_TRIES,
              // Not all at the same moment: those refused together would be refused again.
              delay: (error: unknown, tried: number) =>
                toProblem(error).code === 'too_many_uploads'
                  ? timer(tried * BUSY_WAIT * (0.5 + Math.random() / 2))
                  : throwError(() => error),
            }),
          ),
        ),
      )
      .subscribe({
        next: (event) => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            const percent = Math.floor((100 * event.loaded) / event.total);
            update({ percent, phase: percent < 100 ? 'sending' : 'checking' });
          } else if (event.type === HttpEventType.Response) {
            this.done.set(event.body);
            this.current.set(null);
          }
        },
        error: (error: unknown) =>
          fail(
            unreadable
              ? { key: 'editor.media.unreadable' }
              : faultOf(error, file, kind, this.limits),
          ),
      });
  }

  retry(): void {
    const state = this.current();
    if (state) {
      this.start(state.file, this.limits);
    }
  }

  /** Stops what is under way, and forgets what came of it. */
  reset(): void {
    this.subscription?.unsubscribe();
    this.current.set(null);
    this.done.set(null);
  }

  /** Stops the request, for an editor that is gone. */
  stop(): void {
    this.subscription?.unsubscribe();
  }
}

/** What the browser takes the file to be; the server judges it by its bytes. */
function kindFor({ type, name }: File): MediaKind | null {
  if (type.startsWith('image/') || /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|svg)$/i.test(name)) {
    return 'image';
  }
  if (type.startsWith('audio/') || /\.(mp3|m4a)$/i.test(name)) {
    return 'sound';
  }
  return type.startsWith('video/') || /\.(mp4|mov)$/i.test(name) ? 'video' : null;
}

/** What the text of a fault names: the sizes, as the language writes them. */
export function faultParams({ size, limit }: UploadFault, language: string) {
  return { size: formatBytes(size ?? 0, language), limit: formatBytes(limit ?? 0, language) };
}

function faultOf(
  error: unknown,
  file: File,
  kind: MediaKind | null,
  limits: Limits | undefined,
): UploadFault {
  const response = error instanceof HttpErrorResponse ? error : null;
  const code = (response?.error as { code?: unknown } | null)?.code;
  if (code === 'file_too_large') {
    const limit = kind && limits?.[kind];
    return limit && file.size > limit
      ? { key: 'editor.media.tooLarge', size: file.size, limit }
      : { key: 'editor.media.tooLargeUnknown' };
  }
  // Without a code, it is not the app's server that refused.
  if (response?.status === 413) {
    return { key: 'editor.media.tooLargeForProxy' };
  }
  // A proxy may close the connection while the file is being sent, and its answer is then lost.
  if (response?.status === 0 && kind !== 'image' && file.size > OLD_PROXY_LIMIT) {
    return { key: 'editor.media.brokenOff' };
  }
  if (code === 'unsupported_file') {
    return {
      key:
        kind === 'video'
          ? 'editor.media.wrongVideo'
          : kind === 'sound'
            ? 'editor.media.wrongSound'
            : 'editor.media.wrongFile',
    };
  }
  if (code === 'storage_full') {
    return { key: 'editor.media.spaceFull' };
  }
  const problem = toProblem(error);
  return { key: problem.key, login: problem.code === 'login_required' };
}
