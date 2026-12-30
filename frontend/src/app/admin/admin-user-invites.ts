import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { FormField, FormRoot, form, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';

const MOST = 100;

/** How many invites a user has left to make, which the administrator sets. */
@Component({
  selector: 'app-admin-user-invites',
  imports: [FormField, FormRoot, Icon, TranslatePipe],
  template: `
    <form class="field" [formRoot]="form">
      <label for="user-invites">{{ 'admin.userInvites.label' | translate }}</label>
      <p class="soft small" id="user-invites-help">{{ 'admin.userInvites.help' | translate }}</p>
      <div class="row">
        <input
          class="input"
          id="user-invites"
          inputmode="numeric"
          autocomplete="off"
          enterkeyhint="done"
          [formField]="form"
          [attr.aria-invalid]="error()"
          [attr.aria-describedby]="
            error() ? 'user-invites-help user-invites-error' : 'user-invites-help'
          "
        />
        <button type="submit" class="button" [attr.aria-disabled]="busy()">
          {{ 'admin.userInvites.save' | translate }}
        </button>
      </div>
      @if (error()) {
        <p class="field-error" role="alert" id="user-invites-error">
          <app-icon name="alert" />
          <span>{{ 'errors.field.out_of_range' | translate: { min: 0, max: most } }}</span>
        </p>
      }
    </form>
  `,
  styles: `
    input {
      width: 6em;
    }
  `,
})
export class AdminUserInvites {
  /** As the server last had it. */
  readonly left = input.required<number>();
  readonly busy = input(false);
  readonly save = output<number>();

  protected readonly most = MOST;
  private readonly value = linkedSignal(() => String(this.left()));
  private readonly submitted = signal(false);
  protected readonly form = form(
    this.value,
    (path) => {
      validate(path, ({ value }) =>
        /^\s*\d+\s*$/.test(value()) && Number(value()) <= MOST
          ? undefined
          : { kind: 'out_of_range' },
      );
    },
    {
      submission: {
        action: async () => {
          this.submitted.set(false);
          if (!this.busy()) {
            this.save.emit(Number(this.value()));
          }
        },
        onInvalid: () => this.submitted.set(true),
      },
    },
  );
  protected readonly error = computed(() => this.submitted() && this.form().invalid());
}
