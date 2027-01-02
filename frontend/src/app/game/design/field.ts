import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ListItem, titleOf } from '../../map/suggest';
import { useMapTexts } from '../../map/texts';
import { Icon } from '../../ui/icon';
import { MediaImage } from '../media/media-image';
import { DesignBlock, TypedRight } from './design';
import { followKeyboard, sheet } from './keyboard';
import { SuggestField } from './suggest-field';
import { MAX_ANSWER, couldBeMisread, formatNumber, numberOf, shareOf } from './values';

/** A field block: typed in on a phone, shown on the big screen, and marked once closed. */
@Component({
  selector: 'app-design-field',
  imports: [Icon, MediaImage, SuggestField, TranslatePipe],
  template: `
    @if (screen() === 'stage') {
      @if (right(); as right) {
        <p class="d-answer d-right">
          <app-icon name="check" /><strong class="verbatim">{{ rightText() }}</strong>
        </p>
        @if (nearest().length) {
          <p class="d-nearest">
            {{ 'parts.nearest' | translate }}&ngsp;
            @for (one of nearest(); track $index) {
              <span class="d-one">{{ one }}</span>
            }
          </p>
        }
      } @else {
        <p class="d-answer d-space soft">
          {{ 'parts.onPhones' | translate }}
          @if (block().unit) {
            ({{ block().unit }})
          }
        </p>
      }
    } @else if (right() !== null && unjudged()) {
      <p class="d-answer">
        <app-icon name="clock" /><span class="verbatim">{{ shownValue() }}</span>
      </p>
    } @else if (right() !== null) {
      <p class="d-answer" [class.d-right]="share() > 0" [class.d-wrong]="share() === 0">
        <app-icon [name]="share() > 0 ? 'check' : 'cross'" />
        <span class="verbatim">{{ shownValue() || ('parts.none' | translate) }}</span>
        <strong>{{
          (share() >= 1 ? 'result.correctOne' : share() > 0 ? 'parts.close' : 'result.wrong')
            | translate
        }}</strong>
      </p>
      @if (share() < 1) {
        <p>{{ 'map.right' | translate: { name: rightText() } }}</p>
      }
    } @else if (fixed() && (!block().list || items())) {
      @if (number()) {
        <p>{{ name() }}</p>
      }
      <p class="d-answer d-right">
        <app-icon name="check" /><span class="verbatim">{{ shownValue() }}</span>
        <strong>{{ 'parts.already' | translate }}</strong>
      </p>
    } @else if (block().list) {
      @if (items(); as items) {
        <div #box class="d-typing" (focusin)="open()" (focusout)="focusLeft($event)">
          <div class="d-context">
            @for (text of texts(); track $index) {
              <p class="verbatim">{{ text }}</p>
            }
            @for (picture of pictures(); track picture.id) {
              <app-media-image
                [file]="picture.file!"
                [width]="picture.width"
                [height]="picture.height"
                [country]="picture.country"
              />
            }
          </div>
          <app-suggest-field
            [id]="'field-' + block().id"
            [label]="name()"
            [shownLabel]="!!number()"
            [items]="items"
            [value]="text()"
            [locked]="locked()"
            [answers]="true"
            [waits]="instant()"
            (chosen)="typed.emit($event)"
            (left)="leave()"
          />
        </div>
        <span #done tabindex="-1"></span>
      } @else if (failed()) {
        <p class="banner error" role="alert">{{ 'parts.listFailed' | translate }}</p>
        <button type="button" class="button wide" (click)="retry.emit()">
          {{ 'media.retry' | translate }}
        </button>
      } @else {
        <p class="soft" role="status">{{ 'start.loading' | translate }}</p>
      }
    } @else {
      <div class="field" (focusin)="follow()" (focusout)="unfollow()">
        <label [class.visually-hidden]="!number()" [for]="'field-' + block().id">{{
          name()
        }}</label>
        <span class="d-line">
          <input
            #plain
            class="input"
            type="text"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            enterkeyhint="done"
            [id]="'field-' + block().id"
            [attr.inputmode]="block().number ? 'decimal' : null"
            [attr.maxlength]="block().number ? 30 : max"
            [attr.aria-invalid]="invalid()"
            [placeholder]="'parts.answer' | translate"
            [value]="written()"
            [readOnly]="locked()"
            [class.d-right]="(verdict()?.share ?? 0) > 0"
            [class.d-wrong]="verdict()?.share === 0"
            (input)="type(plain.value)"
            (change)="finished.emit()"
            (keydown.enter)="enter($event, plain)"
          />
          @if (block().unit) {
            <span class="d-unit">{{ block().unit }}</span>
          }
        </span>
        @if (invalid()) {
          <p class="field-error" role="alert">{{ 'parts.number' | translate }}</p>
        } @else if (block().number) {
          <!-- Always there, so that nothing moves as it comes and goes. -->
          <p class="d-read soft small" aria-live="polite">
            @if (readAs(); as number) {
              {{ 'parts.readAs' | translate: { number } }}
            }
          </p>
        }
      </div>
    }
    @if (instant() && screen() !== 'stage' && right() === null) {
      <!-- Always there, so that nothing moves as the verdict comes. -->
      <p class="d-verdict" role="status">
        @if (verdict()?.share; as share) {
          <app-icon name="check" />
          <strong>{{ (share >= 1 ? 'result.correctOne' : 'parts.close') | translate }}</strong>
          @if (share < 1) {
            <span>{{ 'map.right' | translate: { name: rightText() } }}</span>
          }
        } @else if (verdict()?.share === 0) {
          <app-icon name="cross" />
          <strong>{{ 'result.wrong' | translate }}</strong>
          <span>{{ 'map.right' | translate: { name: rightText() } }}</span>
        }
      </p>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    p {
      margin: 0;
    }
    .d-verdict {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: 0.5em;
      min-height: 1lh;
      overflow-wrap: anywhere;
    }
    input.d-right,
    input.d-wrong {
      border-width: var(--border-width-strong);
    }
    .d-read {
      min-height: 1lh;
    }
    .d-line {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .d-line .input {
      flex: 1;
      min-width: 0;
    }
    .d-answer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5em;
      padding: 0.5em 0.75em;
      border: var(--border-width-strong) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      overflow-wrap: anywhere;
    }
    .d-space {
      justify-content: center;
      border-style: dashed;
    }
    .d-right {
      border-color: var(--color-correct);
      background: var(--color-correct-wash);
    }
    .d-wrong {
      border-color: var(--color-wrong);
      background: var(--color-wrong-wash);
    }
    .d-nearest {
      text-align: center;
    }
    /* Several fields on the big screen: the nearest stand beside what is right, if there is room. */
    :host-context(.d-named) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: 0.75em;
    }
    :host-context(.d-named) .d-answer {
      flex: 1 1 12em;
    }
    .d-one:not(:last-child)::after {
      content: ' · ';
    }
    .d-context {
      display: none;
    }
    .d-typing.d-sheet {
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      gap: var(--space-2);
      position: fixed;
      right: 0;
      left: 0;
      z-index: 10;
      box-sizing: border-box;
      padding: var(--space-2) var(--space-3);
      background: var(--color-paper);
      --suggestions: calc(4 * var(--size-target) + 3 * var(--space-1));
    }
    .d-sheet .d-context {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      gap: var(--space-2);
      min-height: 0;
      overflow-y: auto;
    }
  `,
})
export class DesignField {
  readonly block = input.required<DesignBlock>();
  readonly screen = input.required<'stage' | 'phone'>();
  /** A text, a number, or an id or a text of the list. */
  readonly value = input<string | number>();
  /** The entries of the list; null until they are here. */
  readonly items = input<ListItem[] | null>(null);
  readonly locked = input(false);
  /** The list did not come. */
  readonly failed = input(false);
  readonly retry = output<void>();
  /** Once closed. */
  readonly right = input<TypedRight | null>(null);
  /** Right or wrong is told as soon as this is answered: a line is kept for it. */
  readonly instant = input(false);
  /** Told while open: what is right, and the share, or null while it is to be ruled on. */
  readonly verdict = input<{ right: TypedRight; share: number | null } | null>(null);
  /** The answer in a plain or a number field is done: Enter, or the field was left. */
  readonly finished = output<void>();
  /** Everyone's answers, for the host once closed. */
  readonly given = input<{ answer: unknown; nickname: string }[]>();
  /** The host has yet to judge the answer. */
  readonly pending = input(false);
  /** Which field this is, when the question has several; else 0. */
  readonly number = input(0);
  /** Right from before: shown, and cannot be changed. */
  readonly fixed = input(false);
  /** The texts and pictures of the question, shown while the field covers the page. */
  readonly texts = input<string[]>([]);
  readonly pictures = input<DesignBlock[]>([]);

  /** The value, or null when there is none. */
  /** Enter was pressed in the plain field. */
  readonly entered = output<HTMLInputElement>();
  readonly typed = output<string | number | null>();

  protected readonly max = MAX_ANSWER;
  private readonly translate = inject(TranslateService);
  private readonly language = this.translate.currentLang;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly box = viewChild<ElementRef<HTMLElement>>('box');
  private readonly done = viewChild<ElementRef<HTMLElement>>('done');
  private close: (() => void) | null = null;

  protected readonly name = computed(() => {
    this.language();
    return this.number()
      ? this.translate.instant('parts.field', { number: this.number() })
      : this.translate.instant('parts.answer');
  });
  protected readonly text = computed(() => {
    const value = this.value();
    return typeof value === 'string' ? value : null;
  });
  /** What has been typed, which may be no number yet. */
  private readonly own = signal<string | null>(null);
  /** What is in a plain or a number field. */
  protected readonly written = computed(() => {
    const value = this.value();
    return this.own() ?? (typeof value === 'number' ? this.ungrouped(value) : (value ?? ''));
  });
  private readonly left = signal(false);
  protected readonly invalid = computed(
    () =>
      !!this.block().number &&
      this.left() &&
      !!this.written().trim() &&
      this.numberIn(this.written()) === null,
  );

  /** How a number with a separator was understood, without grouping it again. */
  protected readonly readAs = computed(() => {
    const written = this.written();
    const number = couldBeMisread(written) ? this.numberIn(written) : null;
    return number === null ? null : this.ungrouped(number);
  });

  protected readonly share = computed(() => {
    const value = this.value();
    return value === undefined ? 0 : shareOf(value, this.right()!);
  });
  /** A plain text that no accepted one matches may still be taken. */
  protected readonly unjudged = computed(
    () => this.pending() && !!this.right()?.texts && !!this.value() && this.share() === 0,
  );
  protected readonly shownValue = computed(() => this.shown(this.value()));
  protected readonly rightText = computed(() => {
    const right = (this.right() ?? this.verdict()?.right)!;
    if (!right) {
      return '';
    }
    if (right.value !== undefined) {
      return this.shown(right.value);
    }
    return right.items
      ? right.items.map((item) => this.shown(item)).join(', ')
      : (right.texts ?? []).join(', ');
  });
  /** For a number: the three nearest, and who gave them. */
  protected readonly nearest = computed(() => {
    const value = this.right()?.value;
    if (value === undefined) {
      return [];
    }
    return [...(this.given() ?? [])]
      .sort((a, b) => Math.abs(Number(a.answer) - value) - Math.abs(Number(b.answer) - value))
      .slice(0, 3)
      .map(({ answer, nickname }) => `${nickname} ${this.shown(answer as number)}`);
  });

  constructor() {
    // For 'map.right': the screen may have shown no map.
    useMapTexts();
    inject(DestroyRef).onDestroy(() => {
      this.close?.();
      this.unfollow();
    });
  }

  private numberIn(text: string): number | null {
    return numberOf(text, this.language() ?? 'en');
  }

  private ungrouped(value: number): string {
    return new Intl.NumberFormat(this.language() ?? 'en', {
      maximumFractionDigits: 6,
      useGrouping: false,
    }).format(value);
  }

  private shown(value: string | number | undefined): string {
    if (typeof value === 'number') {
      return formatNumber(value, this.language() ?? 'en', this.block().unit);
    }
    return titleOf(this.items() ?? [], value ?? '') ?? value ?? '';
  }

  protected type(text: string): void {
    this.left.set(false);
    this.own.set(text);
    this.typed.emit(this.block().number ? this.numberIn(text) : text.trim() ? text : null);
  }

  /** A list: the field and its suggestions cover what the keyboard leaves. */
  protected open(): void {
    this.close ??= sheet(this.box()!.nativeElement);
  }

  protected focusLeft(event: FocusEvent): void {
    if (!this.box()!.nativeElement.contains(event.relatedTarget as Node | null)) {
      this.close?.();
      this.close = null;
    }
  }

  /** Puts the keyboard away, with the focus where the field was. */
  protected leave(): void {
    this.done()!.nativeElement.focus({ preventScroll: true });
  }

  /** A plain or a number field: the page is made as high as what the keyboard leaves. */
  protected follow(): void {
    this.close ??= followKeyboard((top, height) => {
      const page = this.host.nativeElement.closest<HTMLElement>('main.with-bar');
      if (page) {
        page.style.height = `${height}px`;
        page.style.transform = top ? `translateY(${top}px)` : '';
        this.host.nativeElement.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  protected unfollow(): void {
    if (this.block().list) {
      return;
    }
    this.left.set(true);
    this.close?.();
    this.close = null;
    const page = this.host.nativeElement.closest<HTMLElement>('main.with-bar');
    page?.style.removeProperty('height');
    page?.style.removeProperty('transform');
  }

  protected enter(event: Event, input: HTMLInputElement): void {
    // Enter that picks the word being composed means nothing else.
    if (!(event as KeyboardEvent).isComposing) {
      this.finished.emit();
      this.entered.emit(input);
    }
  }
}
