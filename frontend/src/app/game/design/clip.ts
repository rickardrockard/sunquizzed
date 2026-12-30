import {
  Component,
  afterNextRender,
  afterRenderEffect,
  computed,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../../ui/icon';
import { onRecovery } from '../blocks/media-recovery';
import { Part, PartsPlayer } from '../blocks/parts-player';
import { DesignBlock } from './design';

/** The parts that come at one step. One still to come has none. */
interface Group {
  step: number;
  parts: Part[];
}

/**
 * A sound or video of a design: all of the file, or its parts. With parts that come as clues each
 * step has a button of its own, also those still to come, so that nothing moves when they do.
 * Nothing of the file is fetched before it is played.
 */
@Component({
  selector: 'app-design-clip',
  imports: [Icon, PartsPlayer, TranslatePipe],
  template: `
    @if (video()) {
      <div class="screen">
        <video [appPartsPlayer]="file()"></video>
        @if (player().failed()) {
          <p class="over" role="status">{{ 'media.videoFails' | translate }}</p>
        }
      </div>
    } @else {
      <audio [appPartsPlayer]="file()"></audio>
      <!-- Both texts always take their room, so that a failure moves nothing. -->
      <p class="swap">
        <span [class.unseen]="player().failed()">{{ 'media.sound' | translate }}</span>
        <span [class.unseen]="!player().failed()">{{ 'media.soundFails' | translate }}</span>
      </p>
      <p class="visually-hidden" role="status">
        {{ player().failed() ? ('media.soundFails' | translate) : '' }}
      </p>
    }
    <div class="buttons" [class.several]="buttons().length > 1">
      @for (button of buttons(); track button.step) {
        <button
          type="button"
          class="button"
          [class.primary]="
            prominent() && button.main && !playing(button.step) && !player().failed()
          "
          [attr.aria-disabled]="button.coming"
          (click)="press(button.step)"
        >
          <!-- All it may say takes its room. -->
          <span class="swap">
            @for (label of button.labels; track label.name) {
              <span [class.unseen]="label.name !== shown(button)">
                <app-icon [name]="label.icon" />{{ label.key | translate: { step: button.step } }}
              </span>
            }
          </span>
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      width: 100%;
      min-width: 0;
    }
    .screen {
      position: relative;
      width: min(100%, var(--media-height, 14rem) * 16 / 9);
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
    p {
      margin: 0;
      text-align: center;
    }
    .over {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      padding: var(--space-2);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--space-2);
    }
    .swap {
      display: grid;
      align-items: center;
      justify-items: center;
    }
    .swap > * {
      grid-area: 1 / 1;
    }
    button .swap > * {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }
    /* On a phone the clues' buttons share a line, the icon above the word. */
    @media (max-width: 32rem) {
      .several {
        width: 100%;
      }
      .several button {
        flex: 1 1 6rem;
        padding-inline: var(--space-2);
      }
      .several button .swap > * {
        flex-direction: column;
        gap: 0;
      }
    }
  `,
})
export class DesignClip {
  readonly file = input.required<string>();
  readonly video = input(false);
  /** The parts that are played; without any, all of the file. */
  readonly parts = input<DesignBlock['parts']>();
  /** The step that the block comes at. */
  readonly from = input(1);
  /** With clues: the step that is shown now. */
  readonly step = input<number>();
  /** Plays by itself when it appears and when its clue comes, if the browser lets it. */
  readonly autoplay = input(false);
  /** The button is the main thing to press here. */
  readonly prominent = input(false);

  private readonly player = viewChild.required(PartsPlayer);
  /** The button that was last played from. */
  private readonly chosen = signal<number | null>(null);

  private readonly groups = computed(() => {
    const groups = new Map<number, Group>();
    for (const { from, to, step = this.from() } of this.parts() ?? []) {
      const group = groups.get(step) ?? { step, parts: [] };
      groups.set(step, group);
      if (from !== undefined && to !== undefined) {
        group.parts.push({ from, to });
      }
    }
    return [...groups.values()].sort((a, b) => a.step - b.step);
  });

  protected readonly buttons = computed(() => {
    const groups = this.groups();
    const retry = { name: 'retry', icon: 'alert', key: 'media.retry' };
    if (groups.length > 1) {
      return groups.map(({ step, parts }) => {
        const coming = !parts.length;
        return {
          step,
          coming,
          main: step === this.step(),
          labels: [
            { name: 'play', icon: coming ? 'clock' : 'play', key: 'clip.clue' },
            { name: 'stop', icon: 'pause', key: 'clip.stop' },
            retry,
          ],
        };
      });
    }
    // One button for all: parts are stopped and played from the first, a whole file goes on.
    const whole = !groups.length;
    return [
      {
        step: groups[0]?.step ?? this.from(),
        coming: false,
        main: true,
        labels: [
          {
            name: 'play',
            icon: 'play',
            key: this.video() ? 'media.playVideo' : 'media.playSound',
          },
          { name: 'stop', icon: 'pause', key: whole ? 'media.pause' : 'clip.stop' },
          { name: 'again', icon: 'play', key: 'media.again' },
          retry,
        ],
      },
    ];
  });

  constructor() {
    afterNextRender(() => this.byItself());
    let step: number | undefined;
    afterRenderEffect(() => {
      const next = this.step();
      untracked(() => {
        // A new clue stops what plays, and plays its own.
        if (step !== undefined && next !== step) {
          this.player().stop();
          this.byItself();
        }
        step = next;
      });
    });
    onRecovery(() => {
      if (this.player().failed()) {
        this.byItself();
      }
    });
  }

  protected playing(step: number): boolean {
    return this.player().playing() && this.chosen() === step;
  }

  protected shown({ step }: { step: number }): string {
    const player = this.player();
    if (player.failed()) {
      return 'retry';
    }
    if (this.playing(step)) {
      return 'stop';
    }
    return this.buttons().length === 1 && player.done() ? 'again' : 'play';
  }

  protected press(step: number): void {
    const player = this.player();
    const groups = this.groups();
    if (this.playing(step)) {
      player.stop();
      return;
    }
    const parts = groups.find((group) => group.step === step)?.parts;
    if (groups.length && !parts?.length) {
      return;
    }
    this.chosen.set(step);
    // A whole file that was paused goes on where it was.
    void player.play(parts, parts || player.done() ? 0 : player.time());
  }

  private byItself(): void {
    if (!this.autoplay()) {
      return;
    }
    const groups = this.groups();
    const now = this.step();
    const step = now ?? groups[0]?.step ?? this.from();
    const parts = groups.find((group) => group.step === step)?.parts;
    if (groups.length ? parts?.length : now === undefined || this.from() === now) {
      this.chosen.set(step);
      void this.player().play(parts);
    }
  }
}
