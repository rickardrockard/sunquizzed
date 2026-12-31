import { Component, computed, input, linkedSignal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { mediaUrl } from './media';
import { onRecovery } from './media-recovery';

/**
 * An uploaded picture. Its room is there from the start, by `width` and `height`, so that nothing
 * moves when it arrives. It is as wide as it may be and at most `--media-height` high. It may be
 * enlarged beyond its own pixels, by as much as `--media-enlarge` says: without it, as much as fits.
 */
@Component({
  selector: 'app-media-image',
  imports: [TranslatePipe],
  template: `
    <div class="frame" [style.aspect-ratio]="ratio()" [style.width]="frameWidth()">
      @if (failed()) {
        <div class="gone" role="status">
          <p>{{ 'media.imageGone' | translate }}</p>
          <button type="button" class="button" (click)="again()">
            {{ 'media.retry' | translate }}
          </button>
        </div>
      } @else {
        <img
          [src]="url()"
          [attr.width]="width()"
          [attr.height]="height()"
          [alt]="'media.imageAlt' | translate"
          (error)="failed.set(true)"
        />
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .frame {
      margin-inline: auto;
    }
    img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
      border-radius: var(--radius-medium);
    }
    /* In the picture's place, and scrolls there if the place is very low. */
    .gone {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: safe center;
      gap: var(--space-2);
      height: 100%;
      overflow-y: auto;
      padding: var(--space-2);
      border: var(--border-width) dashed var(--color-edge);
      border-radius: var(--radius-medium);
      text-align: center;
    }
  `,
})
export class MediaImage {
  readonly file = input.required<string>();
  readonly width = input<number>();
  readonly height = input<number>();

  protected readonly url = computed(() => mediaUrl(this.file()));
  protected readonly ratio = computed(() => {
    const ratio = (this.width() ?? 0) / (this.height() ?? 0);
    return Number.isFinite(ratio) && ratio > 0 ? ratio : 4 / 3;
  });
  protected readonly frameWidth = computed(() => {
    const own = this.width();
    const limit = own ? `, ${own}px + var(--media-enlarge, 100vmax)` : '';
    return `min(100%, var(--media-height, 16rem) * ${this.ratio()}${limit})`;
  });
  /** Taken away with the `<img>`, which a new one then asks for the file again. */
  protected readonly failed = linkedSignal({ source: this.file, computation: () => false });

  constructor() {
    onRecovery(() => this.again());
  }

  protected again(): void {
    this.failed.set(false);
  }
}
