import { Component, ElementRef, computed, inject, input } from '@angular/core';
import { FieldTree, FormField, ValidationError, applyEach, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { MAX_ANSWER, cleaned } from '../../game/blocks/free-text';
import { Icon } from '../../ui/icon';
import { InputBlock } from './block';
import { FieldErrors } from './field-errors';

const MAX_ACCEPTED = 20;

export interface FreeTextModel {
  /** `id` tells the rows apart in the page; it is not saved. */
  accepted: { id: string; text: string }[];
}

let rows = 0;
const row = (text = '') => ({ id: `row-${++rows}`, text });

/** The rows that say something: only these are saved. */
function filled({ accepted }: FreeTextModel) {
  return accepted.filter(({ text }) => text.trim());
}

/** The answers that count as right without the host saying so. */
@Component({
  selector: 'app-free-text-editor',
  imports: [FieldErrors, FormField, Icon, TranslatePipe],
  template: `
    <fieldset class="stack tight" [attr.aria-describedby]="idPrefix() + '-accepted-help'">
      <legend class="label">{{ 'editor.accepted' | translate }}</legend>
      <p class="soft small" [id]="idPrefix() + '-accepted-help'">
        {{ 'editor.acceptedHelp' | translate }}
      </p>
      <app-field-errors [errors]="listErrors()" [errorId]="idPrefix() + '-accepted-error'" />
      <!-- Over the values: the field of a removed answer must not be read, even to track it. -->
      @for (value of field().accepted().value(); track value.id; let i = $index) {
        @let text = field().accepted[i].text;
        @let id = idPrefix() + '-accepted-' + i;
        <div>
          <div class="row nowrap">
            <label class="visually-hidden" [for]="id">{{
              'editor.acceptedAnswer' | translate: { number: i + 1 }
            }}</label>
            <input
              class="input"
              type="text"
              autocomplete="off"
              [id]="id"
              [formField]="text"
              [attr.aria-invalid]="errors(text).length > 0"
              [attr.aria-describedby]="errors(text).length ? id + '-error' : null"
            />
            <button
              type="button"
              class="button quiet square"
              [attr.aria-label]="'editor.removeAnswerNamed' | translate: { number: i + 1 }"
              (click)="remove(i)"
            >
              <app-icon name="trash" />
            </button>
          </div>
          <app-field-errors [errors]="errors(text)" [errorId]="id + '-error'" />
        </div>
      }
      <div class="row">
        <button
          type="button"
          class="button add"
          [attr.aria-disabled]="count() >= max"
          [attr.aria-describedby]="count() >= max ? idPrefix() + '-accepted-full' : null"
          (click)="add()"
        >
          <app-icon name="plus" />{{ 'editor.addAccepted' | translate }}
        </button>
        @if (count() >= max) {
          <span class="soft small" [id]="idPrefix() + '-accepted-full'">{{
            'editor.answersFull' | translate: { max }
          }}</span>
        }
      </div>
    </fieldset>
  `,
  styles: `
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0;
    }
    .nowrap {
      flex-wrap: nowrap;
      gap: var(--space-2);
    }
  `,
})
export class FreeTextEditor {
  readonly field = input.required<FieldTree<FreeTextModel>>();
  readonly definition = input.required<unknown>();
  readonly submitted = input.required<boolean>();
  readonly idPrefix = input.required<string>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly max = MAX_ACCEPTED;
  protected readonly count = computed(() => this.field().accepted().value().length);
  protected readonly listErrors = computed(() => {
    const state = this.field().accepted();
    return this.submitted() || state.dirty() ? state.errors() : [];
  });

  protected errors(field: FieldTree<string>) {
    const state = field();
    return this.submitted() || (state.touched() && state.dirty()) ? state.errors() : [];
  }

  protected add(): void {
    if (this.count() < MAX_ACCEPTED) {
      this.change((accepted) => [...accepted, row()]);
      setTimeout(() => this.inputs().at(-1)?.focus());
    }
  }

  protected remove(index: number): void {
    this.change((accepted) => accepted.filter((_, i) => i !== index));
    // The pressed button disappears with its answer.
    setTimeout(() => {
      const fields = this.inputs();
      (
        fields[Math.min(index, fields.length - 1)] ?? this.host.querySelector<HTMLElement>('.add')
      )?.focus();
    });
  }

  private inputs(): HTMLInputElement[] {
    return [...this.host.querySelectorAll('input')];
  }

  private change(change: (accepted: FreeTextModel['accepted']) => FreeTextModel['accepted']) {
    const state = this.field().accepted();
    state.value.update(change);
    state.markAsDirty();
  }
}

export const freeTextInput: InputBlock<FreeTextModel> = {
  editor: FreeTextEditor,
  scoring: 'text-match',
  marks: false,
  none: 'editor.noneAccepted',

  empty: () => ({ accepted: [row()] }),

  carries: () => '',

  adapt: (_definition, answer) => answer,

  read(_definition, _input, scoring) {
    const texts = (scoring as { accepted?: string[] } | null)?.accepted ?? [];
    return { accepted: texts.map((text) => row(text)) };
  },

  write: (_definition, answer) => ({
    input: {},
    // As the server stores them, so that what is saved can be told from what was sent.
    scoring: { accepted: filled(answer).map(({ text }) => cleaned(text)) },
  }),

  schema(path, _definition, refused) {
    applyEach(path.accepted, (item) => {
      validate(item.text, ({ value, valueOf }) =>
        [...cleaned(value())].length > MAX_ANSWER
          ? { kind: 'too_long', max: MAX_ANSWER }
          : refused(`accepted:${valueOf(item.id)}`),
      );
    });
    validate(path.accepted, ({ value }) => {
      const errors: ValidationError[] =
        value().length > MAX_ACCEPTED
          ? [{ kind: 'too_many', max: MAX_ACCEPTED } as ValidationError]
          : refused('accepted');
      return errors;
    });
  },

  faultKey(pointer, answer) {
    if (/^\/(input|scoring(\/accepted)?)$/.test(pointer)) {
      return 'accepted';
    }
    const item = filled(answer)[Number(/^\/scoring\/accepted\/(\d+)$/.exec(pointer)?.[1] ?? NaN)];
    return item ? `accepted:${item.id}` : null;
  },

  valueOf({ accepted }, key) {
    return key === 'accepted'
      ? accepted.map(({ text }) => text)
      : accepted.find((item) => `accepted:${item.id}` === key)?.text;
  },

  describe: (_definition, answer) =>
    filled(answer).map(({ id, text }) => ({ id, text, fixed: false, correct: true })),
};
