import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { mediaKind, mediaUrl } from './media';
import { onRecovery } from './media-recovery';

/** What is being heard, in the whole app: never two at once. */
let heard: HTMLMediaElement | null = null;

/**
 * An uploaded sound or video, with one large button that plays, pauses and plays again. Nothing of
 * the file is fetched before it is played. It stops when it leaves the page. Nothing in it changes
 * size: not with what happens to the file, and not with what the button says.
 */
@Component({
  selector: 'app-media-player',
  imports: [Icon, TranslatePipe],
  template: `
    @if (video()) {
      <div class="screen">
        <video
          #media
          playsinline
          preload="none"
          (play)="started()"
          (pause)="playing.set(false)"
          (ended)="ended.set(true)"
          (error)="broke()"
        ></video>
        @if (failed()) {
          <p class="over" role="status">{{ 'media.videoFails' | translate }}</p>
        }
      </div>
    } @else {
      <audio
        #media
        preload="none"
        (play)="started()"
        (pause)="playing.set(false)"
        (ended)="ended.set(true)"
        (error)="broke()"
      ></audio>
      <!-- Both texts always take their room, so that a failure moves nothing. -->
      <p class="swap about">
        <span [class.unseen]="failed()">{{ 'media.sound' | translate }}</span>
        <span [class.unseen]="!failed()">{{ 'media.soundFails' | translate }}</span>
      </p>
      <!-- There from the start, so that the failure is read out. -->
      <p class="visually-hidden" role="status">
        {{ failed() ? ('media.soundFails' | translate) : '' }}
      </p>
    }
    <button
      type="button"
      class="button"
      [class.primary]="prominent() && !playing() && !failed()"
      (click)="toggle()"
    >
      <span class="swap">
        @for (label of labels(); track label.name) {
          <span [class.unseen]="label.name !== shown()">
            <app-icon [name]="label.icon" />{{ label.key | translate }}
          </span>
        }
      </span>
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: var(--media-direction, row);
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      min-width: 0;
    }
    /* As high as a picture may be, in the shape of most videos. */
    .screen {
      position: relative;
      width: min(100% - var(--media-beside, 0px), var(--media-height, 16rem) * 16 / 9);
      aspect-ratio: 16 / 9;
      overflow: hidden;
      border-radius: var(--radius-medium);
      background: var(--color-sunken);
    }
    video {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .over {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      padding: var(--space-2);
      text-align: center;
    }
    .swap {
      display: grid;
      align-items: center;
      justify-items: center;
    }
    .swap > * {
      grid-area: 1 / 1;
    }
    .about {
      flex: 0 1 auto;
      max-width: 14em;
      text-align: center;
    }
    button .swap > * {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }
  `,
})
export class MediaPlayer {
  readonly file = input.required<string>();
  /** Starts it by itself, if the browser lets it. Read once, when it appears. */
  readonly autoplay = input(false);
  /** The button is the main thing to press here, as on the host's screen. */
  readonly prominent = input(false);

  private readonly element = viewChild.required<ElementRef<HTMLMediaElement>>('media');
  protected readonly video = computed(() => mediaKind(this.file()) === 'video');
  protected readonly playing = signal(false);
  protected readonly ended = signal(false);
  protected readonly failed = signal(false);

  protected readonly labels = computed(() => [
    { name: 'play', icon: 'play', key: this.video() ? 'media.playVideo' : 'media.playSound' },
    { name: 'pause', icon: 'pause', key: 'media.pause' },
    { name: 'again', icon: 'play', key: 'media.again' },
    { name: 'retry', icon: 'alert', key: 'media.retry' },
  ]);
  protected readonly shown = computed(() =>
    this.failed() ? 'retry' : this.playing() ? 'pause' : this.ended() ? 'again' : 'play',
  );

  constructor() {
    // Another file, as in an editor: what was there stops, and nothing of the new one is fetched.
    let file: string | null = null;
    afterRenderEffect(() => {
      const next = this.file();
      untracked(() => {
        if (file !== null && file !== next) {
          this.unload();
        }
        file = next;
      });
    });
    afterNextRender(() => {
      if (this.autoplay()) {
        this.play();
      }
    });
    onRecovery(() => {
      if (this.failed()) {
        this.unload();
        if (this.autoplay()) {
          this.play();
        }
      }
    });
    // A file that is taken out of the page may otherwise go on playing and loading.
    inject(DestroyRef).onDestroy(() => this.unload());
  }

  protected toggle(): void {
    if (this.playing()) {
      this.element().nativeElement.pause();
      this.playing.set(false);
      return;
    }
    if (this.failed()) {
      this.unload();
    }
    this.play();
  }

  /** Must be called from the press itself, or a phone refuses it. */
  private play(): void {
    const media = this.element().nativeElement;
    if (!media.getAttribute('src')) {
      media.setAttribute('src', mediaUrl(this.file()));
    }
    this.ended.set(false);
    this.playing.set(true);
    void media.play()?.catch((error: unknown) => {
      // Refused to start by itself, the button says "Play"; paused before it began, the same.
      this.playing.set(false);
      if ((error as DOMException).name === 'NotSupportedError') {
        this.failed.set(true);
      }
    });
  }

  protected started(): void {
    const media = this.element().nativeElement;
    if (heard && heard !== media) {
      heard.pause();
    }
    heard = media;
    this.playing.set(true);
  }

  protected broke(): void {
    this.playing.set(false);
    this.failed.set(true);
  }

  private unload(): void {
    const media = this.element().nativeElement;
    this.playing.set(false);
    this.ended.set(false);
    this.failed.set(false);
    if (media.getAttribute('src')) {
      media.pause();
      media.removeAttribute('src');
      media.load();
    }
    if (heard === media) {
      heard = null;
    }
  }
}
