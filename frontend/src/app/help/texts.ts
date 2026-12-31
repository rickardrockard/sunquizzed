import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/** The English texts around a help text. The link to the manual is in the first download. */
export function useHelpTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
