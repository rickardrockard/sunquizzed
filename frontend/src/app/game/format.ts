import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

/** A number as the language writes it: "3,010", or "3 010". */
@Pipe({ name: 'points', pure: false })
export class Points implements PipeTransform {
  private readonly language = inject(TranslateService).currentLang;

  transform(value: number): string {
    return new Intl.NumberFormat(this.language() ?? 'en').format(value);
  }
}

/** The key of the text for a place, such as "3rd". The language decides which forms there are. */
export function ordinalKey(place: number, language: string): string {
  return `ordinal.${new Intl.PluralRules(language, { type: 'ordinal' }).select(place)}`;
}
