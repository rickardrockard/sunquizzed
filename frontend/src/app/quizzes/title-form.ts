import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FieldError, Problem, fieldErrorKey } from '../api/problem';
import { Icon } from '../ui/icon';

const MAX_TITLE = 100;

/** A title the server refused, and why. */
export interface RejectedTitle {
  title: string;
  error: FieldError;
}

/** The server's fault for the title of a request, if it has one. */
export function titleFault(problem: Problem) {
  return problem.fields.find((field) => field.pointer === '/title');
}

/** The one field used to create and rename a quiz, and to rename a question type. */
@Component({
  selector: 'app-title-form',
  imports: [FormField, FormRoot, Icon, TranslatePipe],
  template: `
    <!-- A press that moved the focus would show the field's error, which may move the button. -->
    <form [formRoot]="form" (mousedown)="keepFocus($event)">
      <label class="label" [for]="inputId()">{{ label() | translate }}</label>
      <!-- No maxlength: it would silently cut off a pasted title. -->
      <input
        #field
        class="input"
        type="text"
        autocomplete="off"
        aria-required="true"
        [id]="inputId()"
        [formField]="form"
        [attr.aria-invalid]="showError()"
        [attr.aria-describedby]="showError() ? inputId() + '-error' : null"
      />
      @if (showError()) {
        <p class="field-error" role="alert" [id]="inputId() + '-error'">
          <app-icon name="alert" />
          <span>
            @for (error of form().errors(); track error.kind) {
              {{ errorKey(error.kind) | translate: params(error) }}
            }
          </span>
        </p>
      }
      <div class="row actions">
        <ng-content />
        <!-- aria-disabled keeps the focus on the button while the request is under way. -->
        <button
          type="submit"
          class="button"
          [class.primary]="!submitIcon()"
          [attr.aria-disabled]="busy()"
        >
          @if (submitIcon(); as icon) {
            <app-icon [name]="icon" />
          }
          {{ submitLabel() | translate }}
        </button>
      </div>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-width: 0;
    }
    /* The button beside the field, and a fault under both. */
    @media (min-width: 30rem) {
      :host(.inline) form {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        grid-template-areas: 'label label' 'field actions';
        row-gap: var(--space-1);
      }
      :host(.inline) label {
        grid-area: label;
      }
      :host(.inline) input {
        grid-area: field;
      }
      :host(.inline) .field-error {
        grid-column: 1 / -1;
      }
      :host(.inline) .actions {
        grid-area: actions;
      }
    }
  `,
  host: { '[class.inline]': 'inline()' },
})
export class TitleForm {
  readonly title = model('');
  readonly inputId = input.required<string>();
  readonly label = input.required<string>();
  readonly submitLabel = input.required<string>();
  /** An icon for the button, which then stands out less. */
  readonly submitIcon = input<string>();
  readonly inline = input(false);
  /** The most characters it may have. */
  readonly max = input(MAX_TITLE);
  readonly busy = input(false);
  readonly rejected = input<RejectedTitle | null>(null);
  readonly save = output<string>();

  private readonly submitted = signal(false);
  /** Leaving an empty field is not yet a mistake; trying to send it is. */
  protected readonly showError = computed(
    () =>
      this.form().invalid() && (this.submitted() || (this.form().touched() && this.title() !== '')),
  );

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  // The form writes to the parent's signal, so that the typed text outlives this form.
  protected readonly form = form(
    this.title,
    (title) => {
      validate(title, ({ value }) => {
        const text = value();
        if (!text.trim()) {
          return { kind: 'required' };
        }
        if (text.length > this.max()) {
          return { kind: 'too_long', max: this.max() };
        }
        const rejected = this.rejected();
        return rejected?.title === text
          ? { ...rejected.error.params, kind: rejected.error.kind }
          : undefined;
      });
    },
    {
      submission: {
        action: async () => {
          if (!this.busy()) {
            this.save.emit(this.title());
          }
        },
        onInvalid: () => {
          this.submitted.set(true);
          this.focus();
        },
      },
    },
  );

  get element(): Element {
    return this.host.nativeElement;
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  focus(): void {
    this.field().nativeElement.focus();
  }

  /** Forgets that the field was touched, so that an emptied field is not reported. */
  reset(): void {
    this.submitted.set(false);
    this.form().reset();
  }

  protected keepFocus(event: Event): void {
    if ((event.target as Element).closest('button')) {
      event.preventDefault();
    }
  }

  protected errorKey = fieldErrorKey;

  protected params(error: object): Record<string, unknown> {
    return { ...error };
  }
}
