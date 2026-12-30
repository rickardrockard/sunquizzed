import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/**
 * The English texts of the administrator's page. They come with that page and not with the first
 * load, which a player's phone waits for. Call it where the page is created.
 */
export function useAdminTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
