import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FieldTree, FormField, FormRoot, applyEach, form, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { LoginLink } from '../../account/login-link';
import { FieldError, Problem, asksForReload, fieldErrorKey, toProblem } from '../../api/problem';
import { Icon } from '../../ui/icon';
import { FieldErrors } from '../blocks/field-errors';
import { textFaults } from '../blocks/validators';
import { BlockDefinition, NewQuestionType, QuestionType, QuizApi } from '../quiz-api';

export const MAX_TYPE_NAME = 60;
const MAX_OPTION = 100;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const IDS = 'abcdefghijklmnopqrstuvwxyz';

export interface MadeType {
  type: QuestionType;
  /** It was not made now: an equal one was there already. */
  existed: boolean;
}

interface TypeModel {
  name: string;
  /** How many pictures, sounds or videos; text, as radio buttons hold it. */
  files: string;
  /** The input block: one of `WAYS`. */
  way: string;
  multiple: boolean;
  /** `same`: every question of the type has the options written here. */
  options: 'own' | 'same';
  fixed: { key: number; text: string }[];
}

/**
 * The ways to answer that a host can choose among. A new one is an entry here; only one with
 * settings of its own needs more of the form.
 */
const WAYS: {
  block: string;
  label: string;
  help: string;
  input: (model: TypeModel) => BlockDefinition;
}[] = [
  {
    block: 'choice',
    label: 'types.form.choice',
    help: 'types.form.choiceHelp',
    input: ({ multiple, options, fixed }) => ({
      block: 'choice',
      multiple,
      ...(options === 'same'
        ? { options: fixed.map(({ text }, i) => ({ id: IDS[i], text: text.trim() })) }
        : {}),
    }),
  },
  {
    block: 'free-text',
    label: 'types.form.freeText',
    help: 'types.form.freeTextHelp',
    input: () => ({ block: 'free-text' }),
  },
  {
    block: 'pairing',
    label: 'types.form.pairing',
    help: 'types.form.pairingHelp',
    input: () => ({ block: 'pairing' }),
  },
];

/** The form for a new question type, the same on the page of types and in the editor. */
@Component({
  selector: 'app-type-form',
  imports: [FieldErrors, FormField, FormRoot, Icon, LoginLink, TranslatePipe],
  template: `
    <h2 id="type-form-heading">{{ 'types.form.heading' | translate }}</h2>
    <p class="soft small">{{ 'types.form.intro' | translate }}</p>
    <!-- A press that moved the focus would show a field's error, which moves what is pressed. -->
    <form class="stack" [formRoot]="form" (mousedown)="keepFocus($event)">
      <div class="field">
        <label for="type-name">{{ 'types.form.name' | translate }}</label>
        <input
          class="input"
          id="type-name"
          type="text"
          autocomplete="off"
          aria-required="true"
          data-first-focus
          [formField]="form.name"
          [attr.aria-invalid]="errors(form.name).length > 0"
          [attr.aria-describedby]="
            errors(form.name).length ? 'type-name-help type-name-error' : 'type-name-help'
          "
        />
        <p class="soft small" id="type-name-help">{{ 'types.form.nameHelp' | translate }}</p>
        <app-field-errors [errors]="errors(form.name)" errorId="type-name-error" />
      </div>

      <fieldset aria-describedby="type-files-help">
        <legend class="label">{{ 'types.form.files' | translate }}</legend>
        <p class="soft small" id="type-files-help">{{ 'types.form.filesHelp' | translate }}</p>
        <div class="row">
          @for (count of fileCounts; track count) {
            <label class="check">
              <input type="radio" [value]="count" [formField]="form.files" />
              {{ count === '0' ? ('types.form.noFiles' | translate) : count }}
            </label>
          }
        </div>
      </fieldset>

      <fieldset>
        <legend class="label">{{ 'types.form.way' | translate }}</legend>
        @for (way of ways; track way.block) {
          <label class="check described">
            <input
              type="radio"
              [value]="way.block"
              [formField]="form.way"
              [attr.aria-describedby]="'type-way-' + way.block"
            />
            {{ way.label | translate }}
          </label>
          <p class="soft small help" [id]="'type-way-' + way.block">{{ way.help | translate }}</p>
        }
      </fieldset>

      @if (form.way().value() === 'choice') {
        <div>
          <label class="check">
            <input
              type="checkbox"
              [formField]="form.multiple"
              aria-describedby="type-multiple-help"
            />
            {{ 'types.form.multiple' | translate }}
          </label>
          <p class="soft small help" id="type-multiple-help">
            {{ 'types.form.multipleHelp' | translate }}
          </p>
        </div>

        <fieldset>
          <legend class="label">{{ 'types.form.options' | translate }}</legend>
          <label class="check">
            <input type="radio" value="own" [formField]="form.options" />
            {{ 'types.form.ownOptions' | translate }}
          </label>
          <label class="check">
            <input type="radio" value="same" [formField]="form.options" />
            {{ 'types.form.sameOptions' | translate }}
          </label>
          @if (form.options().value() === 'same') {
            <div class="stack tight fixed">
              <p class="soft small">{{ 'types.form.sameOptionsHelp' | translate }}</p>
              <!-- Over the values: the field of a removed option must not be read. -->
              @for (value of form.fixed().value(); track value.key; let i = $index) {
                @let text = form.fixed[i].text;
                @let id = 'type-option-' + value.key;
                <div>
                  <div class="row nowrap">
                    <label class="visually-hidden" [for]="id">{{
                      'types.form.option' | translate: { number: i + 1 }
                    }}</label>
                    <input
                      class="input"
                      type="text"
                      autocomplete="off"
                      aria-required="true"
                      [id]="id"
                      [placeholder]="'types.form.option' | translate: { number: i + 1 }"
                      [formField]="text"
                      [attr.aria-invalid]="errors(text).length > 0"
                      [attr.aria-describedby]="errors(text).length ? id + '-error' : null"
                    />
                    @if (form.fixed().value().length > min) {
                      <button
                        type="button"
                        class="button quiet square"
                        [attr.aria-label]="'types.form.removeOption' | translate: { number: i + 1 }"
                        (click)="remove(value.key)"
                      >
                        <app-icon name="trash" />
                      </button>
                    }
                  </div>
                  <app-field-errors [errors]="errors(text)" [errorId]="id + '-error'" />
                </div>
              }
              @if (form.fixed().value().length < max) {
                <button type="button" class="button add" (click)="add()">
                  <app-icon name="plus" />{{ 'types.form.addOption' | translate }}
                </button>
              } @else {
                <p class="soft small">{{ 'types.form.optionsFull' | translate: { max } }}</p>
              }
            </div>
          }
        </fieldset>
      }

      @if (problem(); as problem) {
        <div class="banner error" role="alert">
          <app-icon name="alert" />
          <div class="stack tight">
            <p>{{ problem.key | translate }}</p>
            @for (fault of otherFaults(); track $index) {
              <p>{{ faultKey(fault.kind) | translate: fault.params }}</p>
            }
            @if (reload()) {
              <p>{{ 'errors.reload' | translate }}</p>
            }
            @if (problem.code === 'login_required') {
              <a class="button" appLogin [newTab]="true">
                {{ 'account.logInNewTab' | translate }}
              </a>
            }
          </div>
        </div>
      }

      <div class="row end">
        <button type="button" class="button" (click)="cancelled.emit()">
          {{ 'editor.cancel' | translate }}
        </button>
        <!-- aria-disabled keeps the focus on the button while the request is under way. -->
        <button type="submit" class="button primary" [attr.aria-disabled]="pending()">
          {{ (pending() ? 'quizzes.saving' : 'types.form.create') | translate }}
        </button>
      </div>
    </form>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    fieldset {
      display: flex;
      flex-direction: column;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0;
    }
    fieldset > .check,
    .row > .check {
      align-self: flex-start;
    }
    /* Under the text of its choice, not under the circle. */
    .help {
      margin-inline-start: calc(1.5rem + var(--space-2));
    }
    .nowrap {
      flex-wrap: nowrap;
      gap: var(--space-2);
    }
    .fixed {
      margin-top: var(--space-2);
    }
    .add {
      align-self: flex-start;
    }
  `,
})
export class TypeForm {
  readonly made = output<MadeType>();
  readonly cancelled = output();

  private readonly api = inject(QuizApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;

  protected readonly ways = WAYS;
  protected readonly fileCounts = ['0', '1', '2', '3'];
  protected readonly min = MIN_OPTIONS;
  protected readonly max = MAX_OPTIONS;
  protected readonly pending = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly otherFaults = signal<FieldError[]>([]);
  /** A fixed answer is a field of the form, though its faults are told at the end. */
  protected readonly reload = computed(() => {
    const problem = this.problem();
    const unmatched = this.otherFaults().filter(
      ({ pointer }) => !/^\/input\/options\/\d+\/text$/.test(pointer),
    );
    const allFields = this.otherFaults().length > 0 && !unmatched.length;
    return !!problem && !allFields && asksForReload(problem, unmatched);
  });
  /** The name that the server refused, and why. */
  private readonly refusedName = signal<{ name: string; fault: FieldError } | null>(null);
  private readonly submitted = signal(false);
  private keys = 0;

  private readonly model = signal<TypeModel>({
    name: '',
    files: '0',
    way: WAYS[0].block,
    multiple: false,
    options: 'own',
    fixed: [this.row(), this.row()],
  });

  protected readonly form = form(
    this.model,
    (path) => {
      validate(path.name, ({ value }) => {
        const refused = this.refusedName();
        return (
          textFaults(value(), MAX_TYPE_NAME) ??
          (refused?.name === value()
            ? { ...refused.fault.params, kind: refused.fault.kind }
            : undefined)
        );
      });
      applyEach(path.fixed, (option) => {
        validate(option.text, ({ value, valueOf }) =>
          valueOf(path.options) === 'same' && valueOf(path.way) === 'choice'
            ? textFaults(value(), MAX_OPTION)
            : undefined,
        );
      });
    },
    {
      submission: {
        action: async () => this.send(),
        onInvalid: () => {
          this.submitted.set(true);
          this.focusInvalid();
        },
      },
    },
  );

  protected errors<T>(field: FieldTree<T>) {
    const state = field();
    return this.submitted() || (state.touched() && state.dirty()) ? state.errors() : [];
  }

  protected faultKey = fieldErrorKey;

  protected add(): void {
    this.form.fixed().value.update((fixed) => [...fixed, this.row()]);
    setTimeout(() => this.optionInputs().at(-1)?.focus());
  }

  protected remove(key: number): void {
    this.form.fixed().value.update((fixed) => fixed.filter((option) => option.key !== key));
    // The pressed button disappears with its option.
    setTimeout(() => this.optionInputs()[0]?.focus());
  }

  protected keepFocus(event: Event): void {
    if ((event.target as Element).closest('button')) {
      event.preventDefault();
    }
  }

  private row() {
    return { key: ++this.keys, text: '' };
  }

  private optionInputs(): HTMLInputElement[] {
    return [...this.host.querySelectorAll<HTMLInputElement>('.fixed input')];
  }

  /** It is at the end of the form, which may be longer than the screen. */
  private showProblem(): void {
    afterNextRender(
      () => this.host.querySelector('form > .row.end')?.scrollIntoView?.({ block: 'nearest' }),
      { injector: this.injector },
    );
  }

  private focusInvalid(): void {
    afterNextRender(
      () => this.host.querySelector<HTMLElement>('input[aria-invalid="true"]')?.focus(),
      { injector: this.injector },
    );
  }

  private send(): void {
    if (this.pending()) {
      return;
    }
    const model = this.model();
    const type: NewQuestionType = {
      name: model.name.trim(),
      content: [
        { block: 'text' },
        ...Array.from({ length: Number(model.files) }, () => ({ block: 'media' })),
      ],
      input: WAYS.find(({ block }) => block === model.way)!.input(model),
    };
    this.pending.set(true);
    this.problem.set(null);
    this.otherFaults.set([]);
    this.api
      .makeType(type)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (made) => this.made.emit(made),
        error: (error: unknown) => {
          this.pending.set(false);
          const problem = toProblem(error);
          const fault = problem.fields.find(({ pointer }) => pointer === '/name');
          if (fault) {
            this.refusedName.set({ name: model.name, fault });
            this.submitted.set(true);
            this.focusInvalid();
          }
          const others = problem.fields.filter((other) => other !== fault);
          this.otherFaults.set(others);
          if (!fault || others.length) {
            this.problem.set(problem);
            this.showProblem();
          }
        },
      });
  }
}
