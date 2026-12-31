import {
  Component,
  ElementRef,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, required } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { AdminApi, adminProblem } from './admin-api';
import { AdminPanel } from './admin-panel';

@Component({
  selector: 'app-admin-login',
  imports: [FormField, FormRoot, Icon, TranslatePipe],
  template: `
    @if (ended()) {
      <div class="banner" role="alert">
        <app-icon name="clock" />
        <p>{{ 'admin.login.ended' | translate }}</p>
      </div>
    }
    <form class="card stack" novalidate [formRoot]="form">
      <h2>{{ 'admin.login.title' | translate }}</h2>
      <div class="field">
        <label for="admin-username">{{ 'admin.login.username' | translate }}</label>
        <input
          #nameField
          class="input"
          id="admin-username"
          type="text"
          autocomplete="username"
          autocapitalize="none"
          spellcheck="false"
          [formField]="form.username"
          [attr.aria-invalid]="tried() && form.username().invalid()"
        />
      </div>
      <div class="field">
        <label for="admin-password">{{ 'admin.login.password' | translate }}</label>
        <input
          class="input"
          id="admin-password"
          type="password"
          autocomplete="current-password"
          [formField]="form.password"
          [attr.aria-invalid]="tried() && form.password().invalid()"
        />
      </div>
      <button type="submit" class="button primary wide" [attr.aria-disabled]="pending()">
        {{ (pending() ? 'admin.login.sending' : 'admin.login.submit') | translate }}
      </button>
      <!-- Below the button: what appears must not move it. -->
      @if (error(); as error) {
        <p class="field-error" role="alert">
          <app-icon name="alert" /><span>{{ error | translate }}</span>
        </p>
      }
    </form>
  `,
})
export class AdminLogin {
  readonly ended = input(false);

  private readonly api = inject(AdminApi);
  private readonly panel = inject(AdminPanel);
  private readonly nameField = viewChild.required<ElementRef<HTMLInputElement>>('nameField');

  protected readonly pending = signal(false);
  protected readonly tried = signal(false);
  /** Translation key. */
  protected readonly error = signal<string | null>(null);

  /** The server took the login, and has not yet said who is here. */
  private taken = false;

  constructor() {
    effect(() => {
      // Still here although the login was taken: the browser did not keep it.
      if (this.panel.view().kind === 'login' && this.taken) {
        this.taken = false;
        untracked(() => {
          this.pending.set(false);
          this.error.set('errors.csrf_failed');
        });
      }
    });
  }

  private readonly model = signal({ username: '', password: '' });
  protected readonly form = form(
    this.model,
    (login) => {
      required(login.username);
      required(login.password);
    },
    {
      submission: {
        action: async () => this.logIn(),
        onInvalid: () => {
          this.tried.set(true);
          this.error.set('admin.login.missing');
          if (this.form.username().invalid()) {
            this.nameField().nativeElement.focus();
          }
        },
      },
    },
  );

  private logIn(): void {
    if (this.pending()) {
      return;
    }
    this.pending.set(true);
    this.error.set(null);
    this.panel.notice.set(null);
    this.panel.problem.set(null);
    const { username, password } = this.model();
    this.api.logIn(username, password).subscribe({
      // Who is here is what the server says next.
      next: () => {
        this.taken = true;
        this.panel.load();
      },
      error: (error: unknown) => {
        this.pending.set(false);
        if (this.panel.left(error)) {
          return;
        }
        const { key, code } = adminProblem(error);
        this.error.set(key);
        // The answer to any request sets the proof anew that the next try needs.
        if (code === 'csrf_failed') {
          this.panel.load();
        }
      },
    });
  }
}
