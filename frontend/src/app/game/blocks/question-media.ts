import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Block } from '../game-state';
import { mediaKind, mediaOf } from './media';
import { MediaImage } from './media-image';
import { MediaPlayer } from './media-player';

/**
 * The files of a question, under its heading: not in it, where a button or a picture does not
 * belong. A page that goes from one question to the next gives each its own.
 *
 * Several pictures and videos stand side by side, and share the height that one of them would have:
 * `--media-height`. A page where they fill the height that is left sets `--media-fill` to 1, so that
 * room is left for the sounds below them. Of sound and video only the first starts by itself.
 */
@Component({
  selector: 'app-question-media',
  imports: [MediaImage, MediaPlayer, TranslatePipe],
  template: `
    @if (seen().length) {
      <div
        class="seen"
        [class.one]="seen().length === 1"
        [class.three]="seen().length === 3"
        [class.video]="hasVideo()"
        [style.grid-template-columns]="columns()"
      >
        @for (item of seen(); track $index) {
          @if (item.kind === 'image') {
            <app-media-image [file]="item.file" [width]="item.width" [height]="item.height" />
          } @else {
            <app-media-player
              [file]="item.file"
              [autoplay]="autoplay() && item === first()"
              [prominent]="prominent() && item === first()"
            />
          }
        }
      </div>
    }
    @if (rest().length) {
      <div class="rest">
        @for (item of rest(); track $index) {
          @if (item.kind === null) {
            <p class="soft">{{ 'game.partMissing' | translate }}</p>
          } @else if (elsewhere()) {
            <p class="soft center">
              {{
                (item.kind === 'video' ? 'media.onPhonesVideo' : 'media.onPhonesSound') | translate
              }}
            </p>
          } @else {
            <app-media-player
              [file]="item.file"
              [autoplay]="autoplay() && item === first()"
              [prominent]="prominent() && item === first()"
            />
          }
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    :host:empty {
      display: none;
    }
    /* With one file, it is as if it stood here by itself. */
    .seen,
    .rest {
      display: contents;
    }
    :host(.several) {
      --media-whole: var(--media-height, 16rem);
    }
    :host(.several) .seen {
      --columns: 2;
      --cell: max(
        var(--media-floor, 0px),
        var(--media-whole) - var(--media-fill, 0) * var(--below, 0px)
      );
      display: grid;
      justify-content: center;
      align-items: center;
      gap: var(--space-3);
    }
    :host(.several) .seen.one {
      --columns: 1;
    }
    :host(.several) .seen.three {
      --columns: 3;
    }
    /* Where the page fills the height, room is left for what stands below. */
    :host(.several.noted) .seen {
      --below: 2.5rem;
    }
    :host(.several.sounding) .seen {
      --below: 4.5rem;
    }
    :host(.several.crowd) .seen {
      --below: 8rem;
    }
    /* Room for the button under a video. */
    :host(.several) .seen.video {
      --narrowest: 11rem;
    }
    :host(.several) .seen > app-media-image {
      --media-height: max(5rem, var(--cell));
    }
    :host(.several) .seen > app-media-player {
      --media-height: max(4rem, var(--cell) - 4rem);
      --media-direction: column;
      --media-beside: 0px;
    }
    :host(.several) .rest {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: var(--space-3) var(--space-6);
    }
    /* With the button below the word, several have room on a line together. */
    :host(.several.crowd) .rest > app-media-player {
      --media-direction: column;
    }
    /* A phone held upright: three in a row would be small, so the third goes below the two. */
    @media (max-width: 32rem) {
      :host(.several) .seen.three {
        --columns: 2;
        --cell: max(15dvh, (var(--media-whole) - var(--space-3)) / 2);
      }
      :host(.several) .seen.three > :last-child {
        grid-column: 1 / -1;
      }
    }
  `,
  host: {
    '[class.several]': 'items().length > 1',
    '[class.noted]': 'rest().length > 0',
    '[class.sounding]': 'players() === 1',
    '[class.crowd]': 'players() > 1',
  },
})
export class QuestionMedia {
  readonly content = input.required<Block[]>();
  /** Sound and video play on the players' phones, not on this screen. */
  readonly elsewhere = input(false);
  readonly autoplay = input(false);
  readonly prominent = input(false);

  protected readonly items = computed(() =>
    this.content()
      .filter((block) => block.block === 'media')
      .map((block) => {
        const media = mediaOf(block);
        return media
          ? { ...media, kind: mediaKind(media.file) }
          : { file: '', width: undefined, height: undefined, kind: null };
      }),
  );
  /** The pictures and the videos that are shown here. */
  protected readonly seen = computed(() =>
    this.items().filter(({ kind }) => kind === 'image' || (kind === 'video' && !this.elsewhere())),
  );
  /** The sounds, and what is said in the place of a file, once for each thing to say. */
  protected readonly rest = computed(() => {
    const rest = this.items().filter((item) => !this.seen().includes(item));
    return rest.filter(
      ({ kind }, at) =>
        (kind !== null && !this.elsewhere()) || rest.findIndex((item) => item.kind === kind) === at,
    );
  });
  /** How many players stand below the pictures, beside what is only words. */
  protected readonly players = computed(() =>
    this.elsewhere() ? 0 : this.rest().filter(({ kind }) => kind !== null).length,
  );
  /** The first sound or video of the question. */
  protected readonly first = computed(() =>
    this.items().find(({ kind }) => kind === 'sound' || kind === 'video'),
  );
  protected readonly hasVideo = computed(() => this.seen().some(({ kind }) => kind === 'video'));
  /**
   * For several, columns that stand close together, to be compared: none wider than the widest
   * picture or video can be shown at the height of `--cell`. A picture is no wider than its own
   * pixels either, where the page says so, see `media-image.ts`. One file has no grid.
   */
  protected readonly columns = computed(() => {
    const shapes = this.seen().map(({ kind, width, height }) =>
      kind === 'video' ? 16 / 9 : width && height ? width / height : 4 / 3,
    );
    const widths = this.seen().map(({ kind, width }) => (kind === 'image' && width) || Infinity);
    const own = Math.max(...widths);
    const limit = Number.isFinite(own) ? `, ${own}px + var(--media-enlarge, 100vmax)` : '';
    const track = `min(var(--cell) * ${Math.max(...shapes)}${limit})`;
    return `repeat(var(--columns), minmax(0, max(var(--narrowest, 0px), ${track})))`;
  });
}
