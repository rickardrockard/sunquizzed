import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  resource,
  signal,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SuggestField } from '../../game/design/suggest-field';
import { useDesignTexts } from '../../game/design/texts';
import { MediaImage } from '../../game/media/media-image';
import { Help } from '../../help/help';
import { ListItem, titleOf } from '../../map/suggest';
import { Icon } from '../../ui/icon';
import { Flag, Flags } from './flags';

/** The room that four suggestions and the bar under them take, and a phone's height. */
const ROOM = 360;
const SHORT = 720;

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
    <div class="search">
      @if (list.error()) {
        <p class="banner error" role="alert">
          <app-icon name="alert" /><span>{{ 'studio.flag.failed' | translate }}</span>
        </p>
        <button type="button" class="button" (click)="list.reload()">
          {{ 'errors.retry' | translate }}
        </button>
      } @else {
        <!-- There while the flags are fetched too, so that it can be written in at once. -->
        <div (focusin)="select($event)" (focusout)="left($event)" (input)="makeRoom()">
          <app-suggest-field
            class="below"
            [shownLabel]="false"
            [id]="'flag-' + blockId()"
            [label]="label()"
            [placeholder]="
              (list.hasValue() ? 'studio.flag.find' : 'studio.flag.loading') | translate
            "
            [items]="list.hasValue() ? list.value().items : none"
            [value]="country()"
            [subject]="'' + restored()"
            (chosen)="choose($event)"
            (left)="restored.set(restored() + 1)"
          />
        </div>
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
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
      /* The suggestions are as wide as all of this, which is more than the field. */
      position: relative;
      /* Clear of the bar at the top, when the page is scrolled to it. */
      scroll-margin-top: 5rem;
    }
    /* The same room with and without a flag, and for every shape of it. */
    .shown {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 4.5rem;
      height: 3rem;
    }
    app-media-image {
      width: 100%;
      --media-height: 3rem;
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
    .search {
      flex: 1 1 0;
      min-width: 0;
    }
    .search p {
      margin: 0;
    }
    /* In a narrow area beside another, the field has the whole width, under its flag. */
    @media (width > 56rem) {
      @container (max-width: 18rem) {
        :host {
          flex-wrap: wrap;
        }
        .search {
          flex-basis: 100%;
          order: 1;
        }
      }
    }
    app-suggest-field {
      position: static;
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

  protected readonly none: ListItem[] = [];
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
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

  /**
   * Typing begins: where the suggestions would not be seen under the field, as over a phone's
   * keyboard, the block is brought to the top. Nothing is being pressed then.
   */
  protected makeRoom(): void {
    const host = this.host.nativeElement;
    const below = window.innerHeight - host.getBoundingClientRect().bottom;
    if (window.innerHeight < SHORT || below < ROOM) {
      host.scrollIntoView?.({ block: 'start' });
    }
  }

  protected left(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    if (!(event.currentTarget as Node).contains(to)) {
      this.restored.update((count) => count + 1);
    }
  }
}
