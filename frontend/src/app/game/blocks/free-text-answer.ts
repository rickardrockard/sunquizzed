import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Block } from '../game-state';
import { MAX_ANSWER, Written, cleaned, written } from './free-text';

/**
 * A field to write the answer in, with the button to send it right under it. While the field has
 * the focus, the page is made as high as what an on-screen keyboard leaves of the window, and the
 * two are scrolled into it.
 */
@Component({
  selector: 'app-free-text-answer',
  imports: [TranslatePipe],
  template: `
    <form class="stack tight" (submit)="$event.preventDefault()">
      <div class="field">
        <label for="live-answer">{{ 'answer.yours' | translate }}</label>
        <!-- No maxlength: it would silently cut off a pasted answer. -->
        <input
          #field
          class="input"
          id="live-answer"
          type="text"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="send"
          [value]="text()"
          [readOnly]="locked() || sent()"
          [attr.aria-invalid]="tooLong()"
          [attr.aria-describedby]="tooLong() ? 'live-answer-long' : 'live-answer-final'"
          (input)="choose()({ text: field.value })"
          (keydown.enter)="enter($event)"
          (focus)="focused()"
          (blur)="blurred()"
        />
      </div>
      <!-- A press keeps the focus, and so the keyboard: nothing moves before the press is done. -->
      <button
        type="button"
        class="button primary wide big"
        [class.unseen]="sent()"
        [attr.aria-disabled]="!ready() || locked()"
        (mousedown)="$event.preventDefault()"
        (click)="press()"
      >
        {{ 'answer.send' | translate }}
      </button>
      @if (tooLong()) {
        <p class="field-error" role="alert" id="live-answer-long">
          {{ 'answer.tooLong' | translate: { max } }}
        </p>
      } @else {
        <p class="center soft small" id="live-answer-final" [class.unseen]="sent()">
          {{ 'answer.final' | translate }}
        </p>
      }
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    .input[readonly] {
      border-style: dashed;
    }
  `,
})
export class FreeTextAnswer {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  readonly locked = input.required<boolean>();
  readonly sent = input.required<boolean>();
  readonly answer = input.required<unknown>();
  readonly choose = input.required<(draft: Written) => void>();
  readonly send = input.required<(answer: Written) => void>();

  protected readonly max = MAX_ANSWER;
  protected readonly text = computed(() => written(this.answer()));
  private readonly length = computed(() => [...cleaned(this.text())].length);
  protected readonly tooLong = computed(() => this.length() > MAX_ANSWER);
  protected readonly ready = computed(() => this.length() > 0 && !this.tooLong());

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly window = inject(DOCUMENT).defaultView!;
  private readonly fit = () => this.fitToKeyboard();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.blurred());
  }

  protected press(): void {
    // Read from the field: a quick press can come before the last letter has been passed on.
    const text = this.field().nativeElement.value;
    const length = [...cleaned(text)].length;
    if (!this.locked() && !this.sent() && length > 0 && length <= MAX_ANSWER) {
      this.send()({ text: cleaned(text) });
    }
  }

  protected enter(event: Event): void {
    event.preventDefault();
    const { repeat, isComposing } = event as KeyboardEvent;
    // Enter may only be choosing a word that the keyboard suggests.
    if (!repeat && !isComposing) {
      this.press();
    }
  }

  protected focused(): void {
    const viewport = this.window.visualViewport;
    viewport?.addEventListener('resize', this.fit);
    viewport?.addEventListener('scroll', this.fit);
    this.fit();
  }

  protected blurred(): void {
    const viewport = this.window.visualViewport;
    viewport?.removeEventListener('resize', this.fit);
    viewport?.removeEventListener('scroll', this.fit);
    const page = this.host.closest('main');
    page?.style.removeProperty('height');
    page?.style.removeProperty('transform');
  }

  private fitToKeyboard(): void {
    const viewport = this.window.visualViewport;
    const page = this.host.closest('main');
    // Zoomed in, the visible part is a matter of where the player looks, not of a keyboard.
    if (!viewport || !page || viewport.scale > 1.01) {
      return;
    }
    page.style.height = `${viewport.height}px`;
    page.style.transform = viewport.offsetTop ? `translateY(${viewport.offsetTop}px)` : '';
    const scroller = this.host.closest('.scroll')!;
    const view = scroller.getBoundingClientRect();
    const box = this.host.getBoundingClientRect();
    // As little as shows the button, and never past the top of the field.
    const below = box.bottom - view.bottom;
    if (below > 0) {
      scroller.scrollTop += Math.min(below, box.top - view.top);
    }
  }
}
