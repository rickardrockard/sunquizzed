import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, FormRoot, form, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { FieldError, REQUEST_TIMEOUT, fieldErrorKey, toProblem } from '../api/problem';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { emailFault } from './email';
import { useInviteTexts } from './texts';

/** `/request-invite`: an email address, which whoever runs the app answers by hand. */
@Component({
  selector: 'app-request-invite-page',
  imports: [FormField, FormRoot, Icon, LanguageChoice, RouterLink, TranslatePipe],
  template: `
    <main class="hero">
      <div class="row spread">
        <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
        <app-language-choice class="push-end" />
      </div>
      @switch (outcome()) {
        @case ('form') {
          <div class="stack tight">
            <h1>{{ 'titles.requestInvite' | translate }}</h1>
            <p class="soft">{{ 'invite.requestText' | translate }}</p>
          </div>
          <form class="card stack" [formRoot]="form">
            <div class="field">
              <label for="email">{{ 'invite.email' | translate }}</label>
              <input
                #field
                class="input"
                id="email"
                type="email"
                autocomplete="email"
                autocapitalize="off"
                enterkeyhint="send"
                aria-required="true"
                [formField]="form"
                [attr.aria-invalid]="shownError() !== null"
                [attr.aria-describedby]="shownError() ? 'email-error' : null"
              />
              @if (shownError(); as error) {
                <p class="field-error" role="alert" id="email-error">
                  <app-icon name="alert" /><span>{{ error.key | translate: error.params }}</span>
                </p>
              }
            </div>
            <button type="submit" class="button primary wide big" [attr.aria-disabled]="sending()">
              {{ (sending() ? 'invite.sending' : 'invite.send') | translate }}
            </button>
          </form>
          @if (problem(); as key) {
            <div class="banner error" role="alert">
              <app-icon name="alert" />
              <p>{{ key | translate }}</p>
            </div>
          }
        }
        @case ('sent') {
          <div class="verdict calm"><app-icon name="check" /></div>
          <div #result class="stack tight center" tabindex="-1">
            <h1>{{ 'invite.sentTitle' | translate }}</h1>
            <p>{{ 'invite.sentText' | translate }}</p>
          </div>
        }
        @case ('closed') {
          <div #result class="stack tight" tabindex="-1">
            <h1>{{ 'titles.requestInvite' | translate }}</h1>
            <p>{{ 'invite.requestClosed' | translate }}</p>
          </div>
        }
      }
      <a class="button quiet wide" routerLink="/">{{ 'notFound.home' | translate }}</a>
    </main>
  `,
})
export class RequestInvitePage {
  private readonly http = inject(HttpClient);
  private asked: Subscription | null = null;

  protected readonly outcome = signal<'form' | 'sent' | 'closed'>('form');
  protected readonly sending = signal(false);
  /** Translation key of why the last request failed. */
  protected readonly problem = signal<string | null>(null);
  private readonly email = signal('');
  private readonly rejected = signal<{ email: string; error: FieldError } | null>(null);
  private readonly submitted = signal(false);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly result = viewChild<ElementRef<HTMLElement>>('result');

  protected readonly form = form(
    this.email,
    (path) => {
      validate(path, ({ value }) => {
        const email = value().trim();
        if (!email) {
          return { kind: 'required' };
        }
        const fault = emailFault(email);
        if (fault) {
          return fault;
        }
        const rejected = this.rejected();
        return rejected?.email === email
          ? { ...rejected.error.params, kind: rejected.error.kind }
          : undefined;
      });
    },
    {
      submission: {
        action: async () => this.send(),
        onInvalid: () => {
          this.problem.set(null);
          this.submitted.set(true);
          this.field()?.nativeElement.focus();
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
      key: error.kind === 'invalid' ? 'invite.emailInvalid' : fieldErrorKey(error.kind),
      params: { ...error },
    };
  });

  constructor() {
    useInviteTexts();
    // The form is gone, and the focus with it.
    effect(() => this.result()?.nativeElement.focus());
    inject(DestroyRef).onDestroy(() => this.asked?.unsubscribe());
  }

  private send(): void {
    if (this.sending()) {
      return;
    }
    this.sending.set(true);
    this.problem.set(null);
    const email = this.email().trim();
    this.asked = this.http
      .post('/api/invite-requests', { email }, { timeout: REQUEST_TIMEOUT })
      .subscribe({
        next: () => this.outcome.set('sent'),
        error: (error: unknown) => this.failed(email, error),
      });
  }

  private failed(email: string, error: unknown): void {
    this.sending.set(false);
    if (error instanceof HttpErrorResponse && error.error?.code === 'registration_closed') {
      this.outcome.set('closed');
      return;
    }
    const problem = toProblem(error);
    const fault = problem.fields.find((field) => field.pointer === '/email');
    if (fault) {
      this.rejected.set({ email, error: fault });
      this.submitted.set(true);
      this.problem.set(null);
      this.field()?.nativeElement.focus();
    } else {
      this.problem.set(
        problem.code === 'too_many_attempts' ? 'invite.requestTooMany' : problem.key,
      );
    }
  }
}
