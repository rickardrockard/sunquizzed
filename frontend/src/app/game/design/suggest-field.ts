import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ListItem, lettersNeeded, plain, suggest, titleOf } from '../../map/suggest';

/**
 * A field where only what is in the list can be chosen. The suggestions stand above it, the best
 * one nearest, in a room of their own when the box around has `--suggestions`.
 */
@Component({
  selector: 'app-suggest-field',
  imports: [TranslatePipe],
  template: `
    <div class="d-suggestions" [id]="listId()" aria-live="polite">
      @for (item of found(); track item.id) {
        <button
          type="button"
          class="d-suggestion"
          (mousedown)="$event.preventDefault()"
          (click)="choose(item.id)"
          (keydown.arrowdown)="walk($event, 1)"
          (keydown.arrowup)="walk($event, -1)"
          (keydown.escape)="escape($event)"
        >
          @if (item.image; as image) {
            <img [src]="image" alt="" />
          }
          <strong>{{ item.name }}</strong>
          @if (other(item); as other) {
            <span class="soft small">{{ other }}</span>
          }
        </button>
      } @empty {
        @if (hint(); as hint) {
          <p class="soft small">{{ hint | translate }}</p>
        }
      }
    </div>
    <div class="field">
      <label [class.visually-hidden]="!shownLabel()" [for]="id()">{{
        label() || ('parts.pick' | translate)
      }}</label>
      <input
        #field
        class="input"
        type="text"
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
        enterkeyhint="done"
        [id]="id()"
        [attr.aria-controls]="listId()"
        [placeholder]="placeholder() || ('parts.pick' | translate)"
        [value]="query()"
        [readOnly]="locked()"
        (input)="type(field.value)"
        (keydown.enter)="enter($event)"
        (keydown.escape)="escape($event)"
        (keydown.arrowdown)="walk($event, 1)"
      />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      position: relative;
    }
    .d-suggestions {
      display: flex;
      /* The best is first in the page, and nearest the field and the thumb. */
      flex-direction: column-reverse;
      gap: var(--space-1);
      /* Over what is above, so that nothing moves as they come and go. */
      position: absolute;
      right: 0;
      bottom: 100%;
      left: 0;
      z-index: 2;
      height: var(--suggestions, auto);
    }
    /* Where there is more room under the field than over it. */
    :host(.below) .d-suggestions {
      flex-direction: column;
      top: 100%;
      bottom: auto;
      padding-top: var(--space-1);
    }
    :host-context(.d-sheet) .d-suggestions {
      position: static;
    }
    .d-suggestion {
      display: flex;
      flex: none;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      min-height: var(--size-target);
      padding: 0 var(--space-3);
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      color: var(--color-ink);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    /* A flag before its name, which stays at the start with it. */
    img {
      box-sizing: border-box;
      flex: none;
      width: 3rem;
      height: 2rem;
      padding: 0.125rem;
      object-fit: contain;
      background: var(--color-flag-page);
      filter: var(--filter-flag);
    }
    img + strong {
      margin-inline-end: auto;
    }
    p {
      margin: 0;
    }
  `,
})
export class SuggestField {
  readonly items = input.required<ListItem[]>();
  /** The id of what is chosen. */
  readonly value = input<string | null>(null);
  readonly id = input.required<string>();
  readonly label = input('');
  /** What is being named: letters typed for another do not stay. */
  readonly subject = input('');
  readonly shownLabel = input(true);
  readonly placeholder = input('');
  readonly locked = input(false);
  /** The id chosen; null when what was chosen is written over. */
  readonly chosen = output<string | null>();
  readonly left = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly language = inject(TranslateService).currentLang;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  private readonly name = computed(() => titleOf(this.items(), this.value() ?? '') ?? '');
  /** What is in the field: the chosen name, until something else is typed. */
  protected readonly query = linkedSignal<{ name: string; subject: string }, string>({
    source: () => ({ name: this.name(), subject: this.subject() }),
    computation: ({ name, subject }, previous) =>
      // Typing over a choice takes it away, and must not take the letters with it.
      !name &&
      previous?.source.subject === subject &&
      previous.source.name &&
      previous.value !== previous.source.name
        ? previous.value
        : name,
  });
  protected readonly listId = computed(() => `${this.id()}-list`);
  protected readonly found = computed(() =>
    this.query() === this.name() || this.locked()
      ? []
      : suggest(this.items(), this.query(), this.language() ?? 'en'),
  );
  protected readonly hint = computed(() => {
    const typed = plain(this.query());
    if (!typed || this.query() === this.name()) {
      return null;
    }
    return typed.length < lettersNeeded(this.items().length) ? 'parts.more' : 'parts.noneInList';
  });

  focus(): void {
    this.field().nativeElement.focus({ preventScroll: true });
  }

  /** What tells an item from others of its name, or the other name that was found. */
  protected other(item: ListItem & { matched: string }): string {
    return item.where ?? (item.matched === item.name ? '' : item.matched);
  }

  protected type(text: string): void {
    this.query.set(text);
    if (this.value() !== null) {
      this.chosen.emit(null);
    }
  }

  protected choose(id: string): void {
    this.query.set(titleOf(this.items(), id)!);
    this.chosen.emit(id);
    this.left.emit();
  }

  protected enter(event: Event): void {
    event.preventDefault();
    const { repeat, isComposing } = event as KeyboardEvent;
    const first = this.found()[0];
    if (!repeat && !isComposing && first) {
      this.choose(first.id);
    }
  }

  /** With the arrows between the field and what is suggested under it. */
  protected walk(event: Event, by: number): void {
    const host = this.host.nativeElement;
    if (!host.classList.contains('below')) {
      return;
    }
    event.preventDefault();
    const found = [...host.querySelectorAll<HTMLElement>('.d-suggestion')];
    const at = found.indexOf(event.target as HTMLElement) + by;
    if (at < 0) {
      this.focus();
    } else {
      found[Math.min(at, found.length - 1)]?.focus();
    }
  }

  protected escape(event: Event): void {
    event.preventDefault();
    this.left.emit();
  }
}
