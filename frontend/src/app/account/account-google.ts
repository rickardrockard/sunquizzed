import { httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LoadError } from '../api/load-error';
import { REQUEST_TIMEOUT } from '../api/problem';
import { Help } from '../help/help';
import { Icon } from '../ui/icon';
import { LoginLink } from './login-link';
import { useAccountTexts } from './texts';

/** On "Mitt konto", while Google is on: whether it is linked, and linking it (ADR 0035). */
@Component({
  selector: 'app-account-google',
  imports: [Help, Icon, LoadError, LoginLink, TranslatePipe],
  template: `
    <div class="card stack">
      <div class="row">
        <h2>{{ 'myGoogle.title' | translate }}</h2>
        <app-help topic="google" />
      </div>
      <div class="state stack tight" role="status">
        @if (link.error(); as error) {
          <app-load-error [error]="error" (retry)="link.reload()" />
        } @else if (link.hasValue()) {
          @if (outcome(); as outcome) {
            <p class="strong">{{ outcome | translate }}</p>
          }
          @if (link.value().linked) {
            <p>{{ 'myGoogle.on' | translate }}</p>
          } @else {
            <p>{{ 'myGoogle.text' | translate }}</p>
            <a class="button wide" appLogin="/account" google="connect">
              <app-icon name="next" />{{ 'myGoogle.connect' | translate }}
            </a>
          }
        }
      </div>
    </div>
  `,
  styles: `
    /* The answer comes after the page: it has its room already. */
    .state {
      min-height: 7rem;
    }
  `,
})
export class AccountGoogle {
  protected readonly link = httpResource<{ linked: boolean }>(() => ({
    url: '/api/account/google',
    timeout: REQUEST_TIMEOUT,
  }));

  /** How linking went, as the login that did it left it in the address. */
  private readonly asked = inject(ActivatedRoute).snapshot.queryParamMap.get('google');
  /** Anyone can write the address: what it says is shown only if the answer agrees. */
  protected readonly outcome = computed(() => {
    if (!this.link.hasValue()) {
      return null;
    }
    const linked = this.link.value().linked;
    switch (this.asked) {
      case 'success':
        return linked ? 'myGoogle.success' : null;
      case 'cancelled':
        return linked ? null : 'myGoogle.cancelled';
      case 'error':
        return linked ? null : 'myGoogle.error';
      default:
        return null;
    }
  });

  constructor() {
    useAccountTexts();
  }
}
