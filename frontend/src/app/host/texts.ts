import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/**
 * The English texts about judging answers. Like those pages, they are not in the first load. Call it
 * where a component of the host is created.
 */
export function useHostTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
