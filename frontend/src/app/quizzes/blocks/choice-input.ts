import { Component, ElementRef, computed, inject, input } from '@angular/core';
import { FieldTree, FormField, ValidationError, applyEach, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { QuestionType } from '../quiz-api';
import { InputBlock } from './block';
import { FieldErrors } from './field-errors';
import { OrStored } from './or-stored';
import { textFaults } from './validators';

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const MAX_OPTION = 100;
const IDS = 'abcdefghijklmnopqrstuvwxyz';

export interface ChoiceOption {
  id: string;
  text: string;
  correct: boolean;
  /** Was correct among several, under a type that allows only one: none was kept. */
  setAside: boolean;
}

export interface ChoiceAnswer {
  options: ChoiceOption[];
}

interface Settings {
  /** May the player pick several? */
  multiple: boolean;
  /** Present when every question of the type has the same options. */
  fixed?: { id: string; text: string }[];
}

function settings({ input }: QuestionType): Settings {
  const { multiple, options } = input as { multiple?: unknown; options?: Settings['fixed'] };
  return { multiple: multiple === true, fixed: options };
}

/** Options the player chooses among, and which of them are correct. */
@Component({
  selector: 'app-choice-editor',
  imports: [AnswerMark, FieldErrors, FormField, Icon, OrStored, TranslatePipe],
  template: `
    <fieldset class="stack tight" [attr.aria-describedby]="describedBy()">
      <legend class="label">
        {{ (rules().fixed ? 'editor.correctAnswer' : 'editor.answers') | translate }}
      </legend>
      <!-- It stays when an answer is marked: nothing moves under the next press. -->
      @if (setAside()) {
        <p class="small">{{ 'editor.onlyOneCorrect' | translate }}</p>
      } @else if (!single()) {
        <p class="soft small">{{ 'editor.markCorrect' | translate }}</p>
      } @else if (!rules().fixed) {
        <p class="soft small">{{ 'editor.markOne' | translate }}</p>
      }
      <!-- Above the answers, beside the control that gets the focus when saving fails. -->
      <app-field-errors [errors]="listErrors()" [errorId]="idPrefix() + '-options-error'" />
      <app-field-errors [errors]="correctErrors()" [errorId]="idPrefix() + '-correct-error'" />
      <!-- Over the values: the field of a removed answer must not be read, even to track it. -->
      @for (value of field().options().value(); track value.id; let i = $index) {
        @let option = field().options[i];
        @let id = idPrefix() + '-option-' + value.id;
        @let fixed = !!rules().fixed;
        <div class="option" [class.written]="!fixed">
          <div class="option-row">
            <app-answer-mark [index]="i" />
            @if (!fixed) {
              <label class="visually-hidden" [for]="id">{{
                'editor.answer' | translate: { number: i + 1 }
              }}</label>
              <input
                class="input"
                type="text"
                autocomplete="off"
                aria-required="true"
                [id]="id"
                [formField]="option.text"
                [attr.aria-invalid]="textErrors(option.text).length > 0"
                [attr.aria-describedby]="textErrors(option.text).length ? id + '-error' : null"
              />
            }
            <label class="check" [for]="id + '-correct'">
              @if (single()) {
                <input
                  type="radio"
                  [id]="id + '-correct'"
                  [name]="idPrefix() + '-correct'"
                  [checked]="option.correct().value()"
                  [attr.aria-invalid]="correctErrors().length > 0"
                  (change)="choose(i)"
                />
              } @else {
                <input
                  type="checkbox"
                  [id]="id + '-correct'"
                  [formField]="option.correct"
                  [attr.aria-invalid]="correctErrors().length > 0"
                  [attr.aria-label]="
                    fixed ? null : ('editor.answerCorrect' | translate: { number: i + 1 })
                  "
                />
              }
              @if (fixed) {
                @let key = 'questionType.' + definition().id + '.options.' + value.id;
                {{ key | translate | orStored: key : value.text }}
              } @else {
                <span aria-hidden="true">{{ 'editor.correct' | translate }}</span>
                @if (single()) {
                  <span class="visually-hidden">{{
                    'editor.answerCorrect' | translate: { number: i + 1 }
                  }}</span>
                }
              }
            </label>
            @if (!fixed && count() > min) {
              <button
                type="button"
                class="button quiet square"
                [attr.aria-label]="'editor.removeAnswerNamed' | translate: { number: i + 1 }"
                (click)="remove(i)"
              >
                <app-icon name="trash" />
              </button>
            }
          </div>
          @if (!fixed) {
            <app-field-errors [errors]="textErrors(option.text)" [errorId]="id + '-error'" />
          }
        </div>
      }
      @if (!rules().fixed) {
        <div class="row">
          <button
            type="button"
            class="button"
            [attr.aria-disabled]="count() >= max"
            [attr.aria-describedby]="count() >= max ? idPrefix() + '-options-full' : null"
            (click)="add()"
          >
            <app-icon name="plus" />{{ 'editor.addAnswer' | translate }}
          </button>
          @if (count() >= max) {
            <span class="soft small" [id]="idPrefix() + '-options-full'">{{
              'editor.answersFull' | translate: { max }
            }}</span>
          }
        </div>
      }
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
    .option {
      margin-bottom: var(--space-1);
    }
    .option-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    .input {
      flex: 1 1 8rem;
      width: auto;
    }
    /* On a narrow screen the text gets the first line to itself. */
    @media (max-width: 30rem) {
      /* Under the answer's own error, so that it reads as belonging to it. */
      .written {
        padding-bottom: var(--space-2);
        border-bottom: var(--border-width) solid var(--color-line);
      }
      /* With large text, too narrow beside the letter: then it goes below it. */
      .written .input {
        flex-basis: calc(100% - 2.25em - var(--space-2));
        min-width: min(10rem, 100%);
      }
      .written .check {
        margin-inline: min(calc(2.25em + var(--space-2)), 16vw) auto;
      }
    }
  `,
})
export class ChoiceEditor {
  readonly field = input.required<FieldTree<ChoiceAnswer>>();
  readonly definition = input.required<QuestionType>();
  readonly submitted = input.required<boolean>();
  readonly idPrefix = input.required<string>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly min = MIN_OPTIONS;
  protected readonly max = MAX_OPTIONS;
  protected readonly rules = computed(() => settings(this.definition()));
  protected readonly single = computed(() => !this.rules().multiple);
  protected readonly count = computed(() => this.field().options().value().length);
  protected readonly setAside = computed(() =>
    this.field()
      .options()
      .value()
      .some((option) => option.setAside),
  );

  private readonly allErrors = computed(() => {
    const state = this.field().options();
    return (state.errors() as (ValidationError & { about?: string })[]).filter(
      () => this.submitted() || state.dirty(),
    );
  });
  protected readonly listErrors = computed(() =>
    this.allErrors().filter((error) => error.about !== 'correct'),
  );
  protected readonly correctErrors = computed(() =>
    this.allErrors().filter((error) => error.about === 'correct'),
  );
  protected readonly describedBy = computed(() => {
    const ids = [
      this.listErrors().length ? `${this.idPrefix()}-options-error` : '',
      this.correctErrors().length ? `${this.idPrefix()}-correct-error` : '',
    ];
    return ids.join(' ').trim() || null;
  });

  protected textErrors(field: FieldTree<string>) {
    const state = field();
    return this.submitted() || (state.touched() && state.dirty()) ? state.errors() : [];
  }

  protected choose(chosen: number): void {
    this.change((options) => options.map((option, i) => ({ ...option, correct: i === chosen })));
  }

  protected add(): void {
    if (this.count() >= MAX_OPTIONS) {
      return;
    }
    this.change((options) => {
      const id = [...IDS].find((letter) => !options.some((option) => option.id === letter))!;
      return [...options, { id, text: '', correct: false, setAside: false }];
    });
  }

  protected remove(index: number): void {
    // The pressed button disappears with its answer.
    const id = this.field().options().value()[index].id;
    this.change((options) => options.filter((option) => option.id !== id));
    setTimeout(() => this.host.querySelector<HTMLElement>('input')?.focus());
  }

  private change(change: (options: ChoiceOption[]) => ChoiceOption[]): void {
    const state = this.field().options();
    state.value.update(change);
    state.markAsDirty();
  }
}

export const choiceInput: InputBlock<ChoiceAnswer> = {
  editor: ChoiceEditor,
  scoring: 'choice-match',
  marks: true,

  empty(definition) {
    const options =
      settings(definition).fixed ?? [...IDS].slice(0, MIN_OPTIONS).map((id) => ({ id, text: '' }));
    return {
      options: options.map(({ id, text }) => ({ id, text, correct: false, setAside: false })),
    };
  },

  // Options of the question's own go to any type that has those too; fixed ones only to the same.
  // Fixed ids are letters by position, so the texts too must be the same.
  carries: (definition) => JSON.stringify(settings(definition).fixed ?? null),

  adapt(definition, { options }) {
    // What the host has marked since some were set aside replaces those.
    const chosen = options.some((option) => option.correct);
    const marked = options.map((option) => (chosen ? option.correct : option.setAside));
    const tooMany = !settings(definition).multiple && marked.filter(Boolean).length > 1;
    return {
      options: options.map((option, i) => ({
        ...option,
        correct: !tooMany && marked[i],
        setAside: tooMany && marked[i],
      })),
    };
  },

  read(definition, input, scoring) {
    const correct = (scoring as { correct?: string[] } | null)?.correct ?? [];
    const options =
      settings(definition).fixed ??
      (input as { options?: { id: string; text: string }[] } | null)?.options ??
      [];
    return {
      options: options.map(({ id, text }) => ({
        id,
        text,
        correct: correct.includes(id),
        setAside: false,
      })),
    };
  },

  write(definition, { options }) {
    return {
      input: settings(definition).fixed
        ? {}
        : { options: options.map(({ id, text }) => ({ id, text })) },
      scoring: { correct: options.filter((option) => option.correct).map((option) => option.id) },
    };
  },

  schema(path, definition, refused) {
    const { multiple, fixed } = settings(definition);
    applyEach(path.options, (option) => {
      validate(option.text, ({ value, valueOf }) => {
        if (fixed) {
          return undefined;
        }
        return textFaults(value(), MAX_OPTION) ?? refused(`option:${valueOf(option.id)}`);
      });
    });
    validate(path.options, ({ value }) => {
      const options = value();
      const correct = options.filter((option) => option.correct).length;
      const errors: (ValidationError & Record<string, unknown>)[] = [];
      if (!fixed && options.length < MIN_OPTIONS) {
        errors.push({ kind: 'too_few', min: MIN_OPTIONS });
      }
      if (!fixed && options.length > MAX_OPTIONS) {
        errors.push({ kind: 'too_many', max: MAX_OPTIONS });
      }
      if (correct < 1) {
        errors.push({ kind: 'too_few', min: 1, one: !multiple, about: 'correct' });
      }
      if (!multiple && correct > 1) {
        errors.push({ kind: 'too_many', max: 1, about: 'correct' });
      }
      return errors.length ? errors : [...refused('options'), ...refused('correct', 'correct')];
    });
  },

  faultKey(pointer, { options }) {
    if (/^\/scoring(\/correct(\/\d+)?)?$/.test(pointer)) {
      return 'correct';
    }
    if (/^\/input(\/options)?$/.test(pointer)) {
      return 'options';
    }
    const option = options[Number(/^\/input\/options\/(\d+)(\/|$)/.exec(pointer)?.[1] ?? NaN)];
    return option ? `option:${option.id}` : null;
  },

  valueOf({ options }, key) {
    if (key === 'options') {
      return options.map((option) => option.id);
    }
    if (key === 'correct') {
      return options.filter((option) => option.correct).map((option) => option.id);
    }
    return options.find((option) => `option:${option.id}` === key)?.text;
  },

  describe(definition, { options }) {
    const fixed = !!settings(definition).fixed;
    return options.map((option) => ({ ...option, fixed }));
  },
};
