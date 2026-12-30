import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/**
 * The English texts of the pages of one user. They come with those pages and not with the first
 * load, which a player's phone waits for. Call it where a component is created.
 */
export function useAccountTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
