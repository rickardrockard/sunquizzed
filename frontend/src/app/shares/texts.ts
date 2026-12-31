import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/** The English texts of the owner's page of shared quizzes. */
export function useSharesTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
