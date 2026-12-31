import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Accounts } from '../account/accounts';
import { Icon } from '../ui/icon';
import { Shell } from '../ui/shell';
import { HelpBody } from './help-body';
import { helpTexts } from './help-texts';
import { SUBJECTS } from './subjects';
import { useHelpTexts } from './texts';

/** `/manual`: every help text by subject, for anyone. `#timing` leads to one of them. */
@Component({
  selector: 'app-manual-page',
  imports: [HelpBody, Icon, RouterLink, Shell, TranslatePipe],
  template: `
    <app-shell>
      <a shellTop class="wordmark" routerLink="/">
        <app-icon name="logo" />{{ 'app.title' | translate }}
      </a>
      <h1 tabindex="-1">{{ 'app.manual' | translate }}</h1>
      @if (subjects(); as subjects) {
        <nav [attr.aria-label]="'help.contents' | translate">
          <ul>
            @for (subject of subjects; track subject.id) {
              <li>
                <a routerLink="/manual" [fragment]="subject.id">{{ subject.name }}</a>
              </li>
            }
          </ul>
        </nav>
        @for (subject of subjects; track subject.id) {
          <section class="stack" [attr.aria-labelledby]="subject.id">
            <h2 [id]="subject.id" tabindex="-1">{{ subject.name }}</h2>
            @for (each of subject.texts; track each.topic) {
              <article class="card stack tight">
                <h3 [id]="each.topic" tabindex="-1">{{ each.text.title }}</h3>
                <app-help-body [text]="each.text" />
              </article>
            }
          </section>
        }
      } @else if (texts.error()) {
        <div class="banner error" role="alert">
          <app-icon name="alert" />
          <div class="stack tight">
            <p>{{ 'help.failed' | translate }}</p>
            <button type="button" class="button" (click)="texts.reload()">
              {{ 'errors.retry' | translate }}
            </button>
          </div>
        </div>
      } @else {
        <p class="soft" role="status">{{ 'help.loading' | translate }}</p>
      }
    </app-shell>
  `,
  styles: `
    nav a {
      display: inline-flex;
      align-items: center;
      min-height: var(--size-target);
    }
    nav ul {
      margin: 0;
      padding-inline-start: 1.25em;
    }
    h2,
    h3 {
      overflow-wrap: break-word;
    }
    h3 {
      font-size: var(--text-large);
    }
    @media print {
      nav {
        display: none;
      }
      article {
        break-inside: avoid;
      }
    }
  `,
})
export class ManualPage {
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly language = inject(TranslateService).currentLang;
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private readonly accounts = inject(Accounts);
  protected readonly texts = helpTexts();
  protected readonly subjects = computed(() => {
    if (!this.texts.hasValue()) {
      return null;
    }
    const texts = this.texts.value();
    const language = this.language() === 'sv' ? 'sv' : 'en';
    const google = this.accounts.google();
    return SUBJECTS.map((subject) => ({
      id: subject.id,
      name: subject[language],
      texts: subject.topics.map((topic) => {
        const { title, text, whenGoogle = [] } = texts[topic];
        return { topic, text: { title, text: google ? [...text, ...whenGoogle] : text } };
      }),
    }));
  });

  constructor() {
    useHelpTexts();
    const injector = inject(Injector);
    // To what the address names, also once the texts are here. Not again when the language changes.
    let last: string | null | undefined;
    effect(() => {
      const fragment = this.fragment();
      if (this.subjects() === null || !fragment || fragment === last) {
        return;
      }
      last = fragment;
      untracked(() =>
        afterNextRender(
          () => {
            const heading = this.host.querySelector<HTMLElement>(`[id="${CSS.escape(fragment)}"]`);
            heading?.scrollIntoView();
            heading?.focus({ preventScroll: true });
          },
          { injector },
        ),
      );
    });
  }
}
