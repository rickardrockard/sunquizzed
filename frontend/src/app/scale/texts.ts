import { inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import en from './texts.en.json';

/**
 * The English texts of the scale. They come with it and not with the first load. Call it where a
 * component that shows them is created.
 */
export function useScaleTexts(): void {
  inject(TranslateService).setTranslation('en', en, true);
}
