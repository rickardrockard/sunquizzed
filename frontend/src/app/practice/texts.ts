import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/** The English texts of practising. They come with its page, not with the first load. */
export function usePracticeTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
