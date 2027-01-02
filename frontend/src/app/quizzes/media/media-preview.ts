import { Component, computed, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { kindOf, mediaUrl } from './media-api';

/**
 * An uploaded file, to see or to play. It fills the box it is put in, whose size is set by the
 * caller, so that nothing moves when the file arrives.
 */
@Component({
  selector: 'app-media-preview',
  imports: [Icon, TranslatePipe],
  template: `
    @if (failed()) {
      <p class="failed soft small">
        <app-icon name="alert" /><span>{{ 'editor.media.cannotShow' | translate }}</span>
      </p>
    } @else {
      @switch (kind()) {
        @case ('flag') {
          <img class="flag" [src]="url()" [alt]="'media.flag' | translate" (error)="fail()" />
        }
        @case ('image') {
          <img [src]="url()" [alt]="'editor.media.picture' | translate" (error)="fail()" />
        }
        @case ('video') {
          <video
            controls
            playsinline
            [preload]="preload()"
            [src]="url()"
            [attr.aria-label]="'editor.media.video' | translate"
            (error)="fail()"
          ></video>
        }
        @default {
          <audio
            controls
            [preload]="preload()"
            [src]="url()"
            [attr.aria-label]="'editor.media.sound' | translate"
            (error)="fail()"
          ></audio>
        }
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 100%;
      min-width: 0;
      min-height: 0;
    }
    img,
    video {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    audio {
      width: 100%;
    }
    img.flag {
      box-sizing: border-box;
      width: auto;
      max-width: 100%;
      aspect-ratio: 3 / 2;
      padding: var(--space-1);
      background: var(--color-flag-page);
      filter: var(--filter-flag);
    }
    .failed {
      display: flex;
      gap: var(--space-2);
      align-items: flex-start;
    }
  `,
})
export class MediaPreview {
  readonly file = input.required<string>();
  /** `none` in a list, where many at once would fetch much. */
  readonly preload = input<'none' | 'metadata'>('metadata');
  protected readonly kind = computed(() => kindOf(this.file()));
  protected readonly url = computed(() => mediaUrl(this.file()));
  protected readonly failed = linkedSignal({ source: this.file, computation: () => false });

  protected fail(): void {
    this.failed.set(true);
  }
}
