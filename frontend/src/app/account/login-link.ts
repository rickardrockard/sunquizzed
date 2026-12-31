import { Directive, computed, inject, input, output } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

/** Where a login that was opened in a new tab ends. */
const DONE = '/login/done';

/**
 * A link to the login, which is a page load and not a route of the app. Keycloak's pages open in
 * the language of the app, and the login leads back to `returnTo`.
 */
@Directive({
  selector: 'a[appLogin]',
  host: {
    '[attr.href]': 'href()',
    '[attr.target]': "newTab() ? '_blank' : null",
    '(click)': 'leaving.emit()',
  },
})
export class LoginLink {
  /** A path of the app. Not used in a new tab: what the user was doing stays in this one. */
  readonly returnTo = input('/', { alias: 'appLogin', transform: (path: string) => path || '/' });
  readonly newTab = input(false);
  /** Opens the form that registers instead of the login. */
  readonly register = input(false);
  /** Goes straight to Google, or links Google to whoever is logged in. */
  readonly google = input<'with' | 'connect'>();
  /** The link is being followed: the last chance to keep what the page holds. */
  readonly leaving = output();

  private readonly language = inject(TranslateService).currentLang;
  protected readonly href = computed(() => {
    const returnTo = encodeURIComponent(this.newTab() ? DONE : this.returnTo());
    const register = this.register() ? 'register=true&' : '';
    const google = this.google() ? `${this.google()}=google&` : '';
    return `/api/login/keycloak?${register}${google}returnTo=${returnTo}&language=${this.language()}`;
  });
}
