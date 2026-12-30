import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';

/** `/login/done`: the end of a login made in a new tab, so that nothing is lost in the old one. */
@Component({
  selector: 'app-logged-in-page',
  imports: [Icon, LanguageChoice, RouterLink, TranslatePipe],
  template: `
    <main class="hero">
      <app-language-choice />
      <div class="verdict calm"><app-icon name="check" /></div>
      <div class="stack tight center">
        <h1>{{ 'loggedIn.title' | translate }}</h1>
        <p class="soft">{{ 'loggedIn.text' | translate }}</p>
      </div>
      <a class="button wide" routerLink="/">{{ 'notFound.home' | translate }}</a>
    </main>
  `,
})
export class LoggedInPage {}
