import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { countryName } from './country-name';
import { mediaKind, mediaUrl } from './media';
import { onRecovery } from './media-recovery';

/**
 * An uploaded picture. Its room is there from the start, by `width` and `height`, so that nothing
 * moves when it arrives. It is as wide as it may be and at most `--media-height` high. It may be
 * enlarged beyond its own pixels, by as much as `--media-enlarge` says: without it, as much as fits.
 *
 * A flag is whole, on a page of its own colour, and is called only "Flag" until its country is told.
 * In a `boxed` place it has a box of 3:2, whatever its shape: every flag there takes the same room.
 */
@Component({
  selector: 'app-media-image',
  imports: [TranslatePipe],
  template: `
    <div
      class="frame"
      [class.flag]="flag()"
      [style.aspect-ratio]="ratio()"
      [style.width]="frameWidth()"
    >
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
          [alt]="
            silent()
              ? ''
              : !flag()
                ? ('media.imageAlt' | translate)
                : named()
                  ? ('media.flagOf' | translate: { country: named() })
                  : ('media.flag' | translate)
          "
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
    .flag {
      box-sizing: border-box;
      padding: min(5%, var(--space-2));
      border-radius: var(--radius-small);
      background: var(--color-flag-page);
    }
    /* Its corners are its own, and the line around it follows its shape. */
    .flag img {
      border-radius: 0;
      filter: var(--filter-flag);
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

  /** Of a flag in an ask, or that something is dragged to. */
  readonly boxed = input(false);
  /** Of a flag, once the question is closed. */
  readonly country = input<string>();
  /** The control or text around it says what it is. */
  readonly silent = input(false);

  private readonly language = inject(TranslateService).currentLang;
  protected readonly url = computed(() => mediaUrl(this.file()));
  protected readonly flag = computed(() => mediaKind(this.file()) === 'flag');
  protected readonly named = computed(() => {
    const country = this.country();
    return country ? countryName(country, this.language() ?? 'en') : '';
  });
  protected readonly ratio = computed(() => {
    if (this.flag() && this.boxed()) {
      return 3 / 2;
    }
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
