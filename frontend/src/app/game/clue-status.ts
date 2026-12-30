import { Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { useDesignTexts } from './design/texts';
import { Points } from './format';

/** Which clue is shown, and what an answer gives now: it is said out as it changes. */
@Component({
  selector: 'app-clue-status',
  imports: [Points, TranslatePipe],
  template: `<p role="status" class="strong">
    {{
      (points() === 1 ? 'clue.statusOne' : 'clue.status')
        | translate: { step: step(), count: count(), points: (points() | points) }
    }}
  </p>`,
})
export class ClueStatus {
  readonly step = input.required<number>();
  readonly count = input.required<number>();
  readonly points = input.required<number>();

  constructor() {
    useDesignTexts();
  }
}
