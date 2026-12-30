import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/** The English texts of typing and naming. They come with `DesignView`, not with the first load. */
export function useDesignTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
