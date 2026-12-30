import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';

/** The date and time of a game, as the language writes them. */
@Pipe({ name: 'when', pure: false })
export class When implements PipeTransform {
  private readonly language = inject(TranslateService).currentLang;

  transform(time: string): string {
    return new Intl.DateTimeFormat(this.language() ?? 'en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(time));
  }
}
