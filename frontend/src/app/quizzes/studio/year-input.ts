import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * A year with a choice of before or after Christ: the number keyboard of a phone has no minus.
 * Its value is written as a number, below 0 before Christ.
 */
@Component({
  selector: 'app-year-input',
  imports: [TranslatePipe],
  template: `
    <input
      class="input"
      inputmode="numeric"
      autocomplete="off"
      [id]="inputId()"
      [value]="digits()"
      [attr.aria-label]="label()"
      [placeholder]="placeholder()"
      (input)="write($any($event.target))"
    />
    <select
      class="input"
      [attr.aria-label]="'studio.scale.era' | translate: { label: label() }"
      (change)="choose($any($event.target).value === 'bc')"
    >
      <option value="bc" [selected]="before()">{{ 'studio.scale.bc' | translate }}</option>
      <option value="ad" [selected]="!before()">{{ 'studio.scale.ad' | translate }}</option>
    </select>
  `,
  styles: `
    :host {
      display: flex;
      gap: var(--space-1);
      min-width: 0;
    }
    /* Beside what it is the year of, or on a line of its own: never narrower than a year. */
    :host(.yearly) {
      flex: 0 0 11rem;
    }
    input {
      flex: 1;
      width: 4rem;
      min-width: 0;
    }
    select {
      flex: none;
      width: auto;
    }
  `,
})
export class YearInput {
  readonly value = input.required<string>();
  readonly label = input.required<string>();
  readonly inputId = input<string>();
  readonly placeholder = input('');
  readonly changed = output<string>();

  protected readonly before = computed(() => /^\s*[-−]/.test(this.value()));
  protected readonly digits = computed(() => this.value().replace(/^\s*[-−]/, ''));

  /** A typed minus chooses before Christ. */
  protected write(box: HTMLInputElement): void {
    const typed = box.value.replace(/^\s*[-−]/, '');
    const before = this.before() || typed !== box.value;
    box.value = typed;
    this.changed.emit(before ? `-${typed}` : typed);
  }

  protected choose(before: boolean): void {
    this.changed.emit(before ? `-${this.digits()}` : this.digits());
  }
}
