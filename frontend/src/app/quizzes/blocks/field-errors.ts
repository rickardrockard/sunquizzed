import { Component, computed, input } from '@angular/core';
import { ValidationError } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { fieldErrorKey } from '../../api/problem';
import { Icon } from '../../ui/icon';

/** Why a field cannot be saved. Point the control's `aria-describedby` at `id`. */
@Component({
  selector: 'app-field-errors',
  imports: [Icon, TranslatePipe],
  template: `
    @if (shown().length) {
      <p class="field-error" role="alert" [id]="errorId()">
        <app-icon name="alert" />
        <span>
          @for (error of shown(); track $index) {
            <span>{{ key(error) | translate: params(error) }} </span>
          }
        </span>
      </p>
    }
  `,
})
export class FieldErrors {
  readonly errors = input.required<readonly ValidationError[]>();
  readonly errorId = input.required<string>();

  /** Text the field cannot read leaves the old value behind; only the reading fault counts. */
  protected readonly shown = computed(() => {
    const unread = this.errors().filter((error) => error.kind === 'parse');
    return unread.length ? unread : this.errors();
  });

  protected key(error: ValidationError): string {
    const { kind, about, one } = error as ValidationError & { about?: string; one?: boolean };
    // Not a whole number; text that is no number at all is reported by the browser's own field.
    if (kind === 'parse' || kind === 'number') {
      return 'errors.field.number';
    }
    // Where only one can be correct, "at least 1" would suggest that there may be more.
    if (about === 'correct' && kind === 'too_few' && one) {
      return 'errors.field.none_correct';
    }
    return about === 'correct' && (kind === 'too_few' || kind === 'too_many')
      ? `errors.field.${kind}_correct`
      : fieldErrorKey(kind);
  }

  protected params(error: object): Record<string, unknown> {
    return { ...error };
  }
}
