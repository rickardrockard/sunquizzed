import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { FormField, FormRoot, form, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { fieldErrorKey } from '../api/problem';
import { emailFault } from '../invite/email';
import { Icon } from '../ui/icon';

/** Makes an invite, for an address or for whoever gets the link. */
@Component({
  selector: 'app-admin-invite-form',
  imports: [FormField, FormRoot, Icon, TranslatePipe],
  template: `
    <form class="card stack" [formRoot]="form">
      <div class="field">
        <label for="invite-email">{{ 'admin.invites.email' | translate }}</label>
        <input
          #field
          class="input"
          id="invite-email"
          type="email"
          autocomplete="off"
          autocapitalize="off"
          enterkeyhint="send"
          [formField]="form"
          [attr.aria-invalid]="shownError() !== null"
          [attr.aria-describedby]="shownError() ? 'invite-email-error' : null"
        />
        @if (shownError(); as error) {
          <p class="field-error" role="alert" id="invite-email-error">
            <app-icon name="alert" /><span>{{ error.key | translate: error.params }}</span>
          </p>
        }
      </div>
      <button type="submit" class="button primary" [attr.aria-disabled]="busy()">
        {{ 'admin.invites.make' | translate }}
      </button>
    </form>
  `,
  styles: `
    button {
      align-self: flex-start;
    }
  `,
})
export class AdminInviteForm {
  readonly busy = input(false);
  /** The address, or '' for none. */
  readonly make = output<string>();

  private readonly email = signal('');
  private readonly submitted = signal(false);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected readonly form = form(
    this.email,
    (path) => {
      validate(path, ({ value }) => {
        const email = value().trim();
        return email ? emailFault(email) : undefined;
      });
    },
    {
      submission: {
        action: async () => {
          if (!this.busy()) {
            this.make.emit(this.email().trim());
          }
        },
        onInvalid: () => {
          this.submitted.set(true);
          this.field().nativeElement.focus();
        },
      },
    },
  );

  protected readonly shownError = computed(() => {
    const error = this.form().errors()[0];
    if (!this.submitted() || !error) {
      return null;
    }
    return {
      key: error.kind === 'invalid' ? 'admin.invites.emailInvalid' : fieldErrorKey(error.kind),
      params: { ...error },
    };
  });

  /** The invite is made: ready for the next. */
  reset(): void {
    this.submitted.set(false);
    this.email.set('');
  }
}
