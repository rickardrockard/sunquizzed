import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/** The English texts of a shared quiz. */
export function useShareTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
