import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { MAX_STEPS } from './clues';

/** When a text or a picture comes: from the start, or as a clue. */
@Component({
  selector: 'app-step-select',
  imports: [TranslatePipe],
  template: `<label>
    <span class="small soft">{{ 'studio.clues.when' | translate }}</span>
    <select class="input" (change)="changed.emit(+$any($event.target).value)">
      @for (step of steps(); track step) {
        <option [value]="step" [selected]="step === value()">
          {{
            (step === 1 ? 'studio.clues.start' : 'studio.clues.at') | translate: { number: step }
          }}
        </option>
      }
    </select>
  </label>`,
  styles: `
    :host {
      display: block;
      margin-top: var(--space-1);
    }
    label {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    select {
      width: auto;
    }
  `,
})
export class StepSelect {
  readonly value = input.required<number>();
  /** How many steps there are now: one more can be chosen. */
  readonly count = input.required<number>();
  /** The first that can be chosen: a part does not come before its block. */
  readonly first = input(1);
  readonly changed = output<number>();

  protected readonly steps = computed(() =>
    Array.from({ length: Math.min(MAX_STEPS, this.count() + 1) }, (_, index) => index + 1).filter(
      (step) => step >= this.first(),
    ),
  );
}
