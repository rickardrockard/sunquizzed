import {
  DestroyRef,
  Directive,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { mediaUrl } from './media';
import { onRecovery } from './media-recovery';

/** A piece of a sound or video, in seconds, see "Sound and video" in docs/contracts/studio.md. */
export interface Part {
  from: number;
  to: number;
}

/** The silence between two parts, in ms. A video keeps its last picture meanwhile. */
export const BETWEEN_PARTS = 500;
/** How often it is looked whether a part has ended, in ms: the browser says it far too seldom. */
const LOOK_EVERY = 25;

/** How long playing all of `parts` takes, as the server reckons the time of a question. */
export function playingSeconds(parts: readonly Part[]): number {
  if (!parts.length) {
    return 0;
  }
  const heard = parts.reduce((sum, { from, to }) => sum + to - from, 0);
  const all = heard + ((parts.length - 1) * BETWEEN_PARTS) / 1000 + 1;
  // Not one more for what adding fractions leaves over.
  return Math.ceil(Math.round(all * 100) / 100);
}

let silence: (() => void) | null = null;

/** Only one sound or video is heard in the app: the one before is silenced by its own `stop`. */
export function onlyOne(stop: () => void): void {
  if (silence !== stop) {
    silence?.();
    silence = stop;
  }
}

/**
 * Plays a sound or video, all of it or parts after each other, on the `audio` or `video` element it
 * stands on. The element draws nothing of its own: the page draws its buttons from the signals.
 *
 * ```html
 * <audio [appPartsPlayer]="file" #player="partsPlayer"></audio>
 * <button (click)="player.play(parts)">Play</button>
 * ```
 *
 * Nothing of the file is fetched before `play`, `seek` or `load`. `play` must be called from the
 * press itself, or a phone refuses it.
 */
@Directive({
  selector: 'audio[appPartsPlayer], video[appPartsPlayer]',
  exportAs: 'partsPlayer',
  host: {
    preload: 'none',
    playsinline: '',
    '(pause)': 'pausedByOthers()',
    '(ended)': 'ranOut()',
    '(error)': 'broke()',
    '(timeupdate)': 'look()',
    '(seeked)': 'look()',
    '(loadedmetadata)': 'measured()',
    '(durationchange)': 'measured()',
  },
})
export class PartsPlayer {
  /** The name of the uploaded file. */
  readonly file = input.required<string>({ alias: 'appPartsPlayer' });

  private readonly isPlaying = signal(false);
  private readonly hasFailed = signal(false);
  private readonly isDone = signal(false);
  private readonly now = signal(0);
  private readonly length = signal<number | null>(null);
  private readonly index = signal<number | null>(null);

  /** From the press until the last part has ended, also in the silences. */
  readonly playing = this.isPlaying.asReadonly();
  /** The file could not be had or played; `play` tries again. */
  readonly failed = this.hasFailed.asReadonly();
  /** It has been played to its end. */
  readonly done = this.isDone.asReadonly();
  /** Where in the file it is, in seconds. */
  readonly time = this.now.asReadonly();
  /** How long the file is, once known. */
  readonly duration = this.length.asReadonly();
  /** Which of the parts given to `play` is under way, from 0; null for all of the file. */
  readonly part = this.index.asReadonly();

  private readonly media: HTMLMediaElement = inject(ElementRef).nativeElement;
  private parts: readonly Part[] | null = null;
  /** Where to begin, until the browser knows enough to go there. */
  private wanted: number | null = null;
  private between = false;
  /** `load` was called: a file that replaces this one is to be measured too. */
  private eager = false;
  private run = 0;
  private watch: ReturnType<typeof setInterval> | undefined;
  private pause: ReturnType<typeof setTimeout> | undefined;
  private readonly quiet = () => this.stop();

  constructor() {
    // Another file, as in an editor: what was there goes.
    afterRenderEffect(() => {
      this.file();
      untracked(() => {
        if (this.stale()) {
          this.unload();
        }
        if (this.eager) {
          this.fetch();
        }
      });
    });
    onRecovery(() => {
      if (this.hasFailed()) {
        this.unload();
      }
    });
    // A file that is taken out of the page may otherwise go on playing and loading.
    inject(DestroyRef).onDestroy(() => this.unload());
  }

  /**
   * Plays `parts` in the order of the list, or without any all of the file from `at`. What plays
   * stops first, here and elsewhere. False if the browser would not start: then a button is needed.
   */
  play(parts?: readonly Part[] | null, at = 0): Promise<boolean> {
    this.stop();
    if (this.hasFailed()) {
      this.unload();
    }
    this.fetch();
    onlyOne(this.quiet);
    this.parts = parts?.length ? parts : null;
    this.isDone.set(false);
    this.isPlaying.set(true);
    return this.begin(0, at);
  }

  /** Stops where it is. `time` stays, so that playing can go on from there. */
  stop(): void {
    if (!this.isPlaying()) {
      return;
    }
    this.run++;
    this.isPlaying.set(false);
    this.index.set(null);
    this.between = false;
    this.wanted = null;
    clearInterval(this.watch);
    clearTimeout(this.pause);
    this.media.pause();
  }

  /** Goes to a place in the file. Parts that play stop; all of the file goes on from there. */
  seek(seconds: number): void {
    if (this.parts) {
      this.stop();
      this.parts = null;
    }
    this.fetch();
    this.media.currentTime = seconds;
    this.wanted = seconds;
    this.now.set(seconds);
  }

  /** Fetches enough to know how long the file is: for where its parts are chosen. */
  load(): void {
    this.eager = true;
    this.media.preload = 'metadata';
    this.fetch();
  }

  /** Whether the element still has another file than the one asked for. */
  private stale(): boolean {
    const src = this.media.getAttribute('src');
    return !!src && src !== mediaUrl(this.file());
  }

  private fetch(): void {
    if (this.stale()) {
      this.unload();
    }
    if (!this.media.getAttribute('src')) {
      this.media.setAttribute('src', mediaUrl(this.file()));
    }
  }

  private begin(index: number, at: number): Promise<boolean> {
    const parts = this.parts;
    const length = this.length();
    // A part that begins after the end of the file has nothing to play.
    while (parts && length !== null && index < parts.length && parts[index].from >= length) {
      index++;
    }
    if (parts && index >= parts.length) {
      this.finish();
      return Promise.resolve(true);
    }
    const from = parts ? parts[index].from : at;
    this.between = false;
    this.index.set(parts ? index : null);
    this.media.currentTime = from;
    this.wanted = from;
    this.now.set(from);
    clearInterval(this.watch);
    this.watch = setInterval(() => this.look(), LOOK_EVERY);
    const run = this.run;
    return Promise.resolve(this.media.play()).then(
      () => true,
      (error: unknown) => {
        const { name } = error as DOMException;
        if (run !== this.run || name === 'AbortError') {
          return true;
        }
        this.stop();
        if (name === 'NotSupportedError') {
          this.hasFailed.set(true);
          return true;
        }
        return false;
      },
    );
  }

  protected look(): void {
    this.now.set(this.media.currentTime);
    const index = this.index();
    if (this.isPlaying() && !this.between && index !== null) {
      if (this.media.currentTime >= this.parts![index].to - 0.02) {
        this.next(index);
      }
    }
  }

  private next(index: number): void {
    if (index + 1 >= this.parts!.length) {
      this.finish();
      return;
    }
    this.between = true;
    clearInterval(this.watch);
    this.media.pause();
    this.pause = setTimeout(() => void this.begin(index + 1, 0), BETWEEN_PARTS);
  }

  private finish(): void {
    this.stop();
    this.isDone.set(true);
  }

  protected ranOut(): void {
    if (!this.isPlaying() || this.between) {
      return;
    }
    const index = this.index();
    if (index === null) {
      this.finish();
    } else {
      this.next(index);
    }
  }

  /** A call, taken out headphones and the like: a late word of our own pause says it plays. */
  protected pausedByOthers(): void {
    if (!this.between && this.media.paused && !this.media.ended) {
      this.stop();
    }
  }

  protected measured(): void {
    const { duration } = this.media;
    this.length.set(Number.isFinite(duration) ? duration : null);
    // Some browsers forget where to begin when it was said before they knew the file.
    if (this.wanted !== null && this.media.currentTime < this.wanted - 0.5) {
      this.media.currentTime = this.wanted;
    }
    this.wanted = null;
  }

  protected broke(): void {
    this.stop();
    this.hasFailed.set(true);
  }

  private unload(): void {
    this.stop();
    this.parts = null;
    this.isDone.set(false);
    this.hasFailed.set(false);
    this.length.set(null);
    this.now.set(0);
    if (this.media.getAttribute('src')) {
      this.media.removeAttribute('src');
      this.media.load();
    }
  }
}
