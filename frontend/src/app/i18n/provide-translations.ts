import { HttpClient } from '@angular/common/http';
import {
  EnvironmentProviders,
  Injectable,
  Provider,
  inject,
  provideAppInitializer,
} from '@angular/core';
import {
  TranslateLoader,
  TranslateService,
  TranslationObject,
  provideTranslateLoader,
  provideTranslateService,
} from '@ngx-translate/core';
import { Observable, catchError, firstValueFrom, of, retry, timeout } from 'rxjs';
import en from '../../../public/i18n/en.json';
import { REQUEST_TIMEOUT } from '../api/problem';
import { preferredLanguage } from './languages';

/** Built into the app, and the fallback for the other languages. */
export const DEFAULT_LANGUAGE = 'en';

/** How long the first screen waits for its language before it shows in English. */
export const FIRST_WAIT = 3000;

/**
 * Fetches a language. The limit is on all attempts together: a fetch that hangs fails, and the
 * next change of language makes a new one.
 */
@Injectable()
class Texts implements TranslateLoader {
  private readonly http = inject(HttpClient);

  getTranslation(language: string): Observable<TranslationObject> {
    return this.http
      .get<TranslationObject>(`i18n/${language}.json`)
      .pipe(retry({ count: 2, delay: 500 }), timeout(REQUEST_TIMEOUT));
  }
}

/**
 * Texts live in `public/i18n/<language>.json`. English is built into the app, so
 * there is always something readable to show; other languages are fetched.
 */
export function provideTranslations(): (Provider | EnvironmentProviders)[] {
  return [
    provideTranslateService({ loader: provideTranslateLoader(Texts) }),
    provideAppInitializer(() => {
      const translate = inject(TranslateService);
      translate.setTranslation(DEFAULT_LANGUAGE, en);
      translate.setFallbackLang(DEFAULT_LANGUAGE);
      translate.use(DEFAULT_LANGUAGE);
      // Waited for, so that the first screen is not in English for a moment. A fetch that is slow
      // goes on, and the language changes when it arrives.
      return firstValueFrom(
        translate.use(preferredLanguage()).pipe(
          timeout(FIRST_WAIT),
          catchError(() => of(null)),
        ),
      );
    }),
  ];
}
