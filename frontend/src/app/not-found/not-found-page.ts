import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';

@Component({
  selector: 'app-not-found-page',
  imports: [LanguageChoice, Icon, RouterLink, TranslatePipe],
  template: `
    <main class="hero">
      <div class="row spread">
        <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
        <app-language-choice class="push-end" />
      </div>
      <div class="stack tight">
        <h1>{{ 'notFound.title' | translate }}</h1>
        <p class="soft">{{ 'notFound.text' | translate }}</p>
      </div>
      <a class="button wide" routerLink="/">{{ 'notFound.home' | translate }}</a>
    </main>
  `,
})
export class NotFoundPage {}
