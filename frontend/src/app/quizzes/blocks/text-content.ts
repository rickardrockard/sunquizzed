import { Component, computed, input } from '@angular/core';
import { FieldTree, FormField, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { ContentBlock } from './block';
import { FieldErrors } from './field-errors';
import { textFaults } from './validators';

const MAX_TEXT = 300;

export interface TextValue {
  text: string;
}

/** The question, or one part of it, as text. */
@Component({
  selector: 'app-text-content',
  imports: [FieldErrors, FormField, TranslatePipe],
  template: `
    <div class="field">
      <label [for]="id()">{{
        (part() === null ? 'editor.text' : 'editor.textPart') | translate: { number: part() }
      }}</label>
      <!-- No maxlength: it would silently cut off a pasted question. -->
      <textarea
        class="input"
        rows="2"
        aria-required="true"
        [id]="id()"
        [formField]="field().text"
        [attr.aria-invalid]="errors().length > 0"
        [attr.aria-describedby]="errors().length ? id() + '-error' : null"
      ></textarea>
      <app-field-errors [errors]="errors()" [errorId]="id() + '-error'" />
    </div>
  `,
})
export class TextContentEditor {
  readonly field = input.required<FieldTree<TextValue>>();
  readonly submitted = input.required<boolean>();
  readonly idPrefix = input.required<string>();
  /** Which text this is, from 1; null when the question has only one. */
  readonly part = input.required<number | null>();
  /** Its place among the content blocks. */
  readonly slot = input.required<number>();

  protected readonly id = computed(() => `${this.idPrefix()}-text`);
  protected readonly errors = computed(() => {
    const state = this.field().text();
    return this.submitted() || (state.touched() && state.dirty()) ? state.errors() : [];
  });
}

export const textContent: ContentBlock<TextValue> = {
  editor: TextContentEditor,
  empty: () => ({ text: '' }),
  read: (value) => ({ text: (value as TextValue | null | undefined)?.text ?? '' }),
  write: ({ text }) => ({ text }),
  schema(path, refused) {
    validate(path.text, ({ value }) => textFaults(value(), MAX_TEXT) ?? refused('text'));
  },
  // A fault in the value as a whole is shown at its one field.
  faultKey: (pointer) => (pointer === '' || pointer === '/text' ? 'text' : null),
  valueOf: ({ text }) => text,
  describe: ({ text }) => text,
};
