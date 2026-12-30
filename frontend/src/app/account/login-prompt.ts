import { Component, computed, effect, inject, input, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Accounts } from './accounts';
import { LoginLink } from './login-link';
import { NewcomerHint } from './newcomer-hint';
import { injectRegistration } from './registration';

/** In place of what needs a login: what logging in gives, and the way back to this page. */
@Component({
  selector: 'app-login-prompt',
  imports: [LoginLink, NewcomerHint, TranslatePipe],
  template: `
    <div class="card stack">
      <h2>{{ heading() | translate }}</h2>
      <p>{{ explanation() | translate }}</p>
      <a class="button primary wide big" [appLogin]="url">{{ 'account.logIn' | translate }}</a>
      <!-- Last: it comes when the server has answered, and moves nothing above it. -->
      @if (newcomer() && registration.state()) {
        <app-newcomer-hint [registration]="registration.state()" />
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class LoginPrompt {
  /** Keys of what a login gives here; those of the quizzes unless said. */
  readonly heading = input('loginPrompt.title');
  readonly explanation = input('loginPrompt.text');
  protected readonly url = inject(Router).url;
  protected readonly registration = injectRegistration();
  private readonly accounts = inject(Accounts);
  /** Only where quizzes are made is a guest told how to get an account. */
  protected readonly newcomer = computed(
    () => this.explanation() === 'loginPrompt.text' && this.accounts.state().kind === 'guest',
  );

  constructor() {
    effect(() => {
      if (this.newcomer()) {
        untracked(() => this.registration.ask());
      }
    });
  }
}
