import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/**
 * The English texts of requesting and opening an invite. They come with those pages and not with the
 * first load. Call it where a component is created.
 */
export function useInviteTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
