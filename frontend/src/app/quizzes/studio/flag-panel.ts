import { Component, computed, inject, input, output, resource, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SuggestField } from '../../game/design/suggest-field';
import { useDesignTexts } from '../../game/design/texts';
import { MediaImage } from '../../game/media/media-image';
import { Help } from '../../help/help';
import { titleOf } from '../../map/suggest';
import { Icon } from '../../ui/icon';
import { Flag, Flags } from './flags';

/**
 * A flag block in the studio: the flag, and the field where its country is typed. Both are there
 * from the start and stay, so that nothing moves when one is chosen or changed.
 */
@Component({
  selector: 'app-studio-flag',
  imports: [Help, Icon, MediaImage, SuggestField, TranslatePipe],
  template: `
    <div class="shown">
      @if (file(); as file) {
        <app-media-image [file]="file" [boxed]="true" [silent]="true" />
      } @else {
        <span class="none"><app-icon name="flag" /></span>
      }
    </div>
    <div class="find">
      @if (list.error()) {
        <p class="banner error" role="alert">
          <app-icon name="alert" /><span>{{ 'studio.flag.failed' | translate }}</span>
        </p>
        <button type="button" class="button" (click)="list.reload()">
          {{ 'errors.retry' | translate }}
        </button>
      } @else if (list.hasValue()) {
        <div (focusin)="select($event)" (focusout)="left($event)">
          <app-suggest-field
            [id]="'flag-' + blockId()"
            [label]="label()"
            [placeholder]="'studio.flag.find' | translate"
            [items]="list.value().items"
            [value]="country()"
            [subject]="'' + restored()"
            (chosen)="choose($event)"
            (left)="restored.set(restored() + 1)"
          />
        </div>
      } @else {
        <p class="soft" role="status">{{ 'studio.flag.loading' | translate }}</p>
      }
      <!-- For those who do not see the field change. -->
      <p class="visually-hidden" aria-live="polite">
        @if (said(); as name) {
          {{ 'studio.flag.chosen' | translate: { name } }}
        }
      </p>
    </div>
    @if (help()) {
      <app-help topic="flags" />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--space-2);
      min-width: 0;
    }
    /* The same room with and without a flag, and for every shape of it. */
    .shown {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 6rem;
      height: 4rem;
    }
    app-media-image {
      width: 100%;
      --media-height: 4rem;
    }
    .none {
      display: grid;
      place-items: center;
      box-sizing: border-box;
      width: 100%;
      height: 100%;
      border: 2px dashed var(--color-edge);
      border-radius: var(--radius-medium);
      color: var(--color-ink-soft);
    }
    .find {
      flex: 1 1 10rem;
      min-width: 0;
    }
    .find p {
      margin: 0;
    }
    app-suggest-field {
      --suggestions: auto;
    }
  `,
})
export class StudioFlag {
  readonly blockId = input.required<string>();
  /** The block's file; empty before a flag is chosen. */
  readonly file = input.required<string>();
  /** What the field is called: with which of the answers or things it is. */
  readonly label = input.required<string>();
  /** The question mark that explains flags: once for a question. */
  readonly help = input(false);
  readonly chosen = output<Flag>();

  private readonly flags = inject(Flags);
  private readonly language = inject(TranslateService).currentLang;
  protected readonly list = resource({
    params: () => this.language() ?? 'en',
    loader: () => this.flags.load(),
  });
  protected readonly country = computed(() => {
    if (!this.list.hasValue()) {
      return null;
    }
    const found = [...this.list.value().flags.values()].find((flag) => flag.file === this.file());
    return found?.country ?? null;
  });
  /** Counted up to put the chosen name back where something else was typed and left. */
  protected readonly restored = signal(0);
  protected readonly said = signal('');

  constructor() {
    useDesignTexts();
  }

  protected choose(id: string | null): void {
    // What is typed over a name leaves the flag as it is, until another is chosen.
    if (id === null || !this.list.hasValue()) {
      return;
    }
    const { flags, items } = this.list.value();
    this.said.set(titleOf(items, id) ?? '');
    this.chosen.emit(flags.get(id)!);
  }

  /** A press in a filled field writes over all of it. */
  protected select(event: FocusEvent): void {
    if (event.target instanceof HTMLInputElement) {
      event.target.select();
    }
  }

  protected left(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    if (!(event.currentTarget as Node).contains(to)) {
      this.restored.update((count) => count + 1);
    }
  }
}
