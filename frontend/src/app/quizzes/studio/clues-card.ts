import { Component, computed, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { chooseStays, stepPointsOf, turnOn } from './clues';
import { Model } from './model';
import { Help } from '../../help/help';

/** Turns clues on, and says what each step gives. */
@Component({
  selector: 'app-studio-clues',
  imports: [Help, TranslatePipe],
  template: `
    <div class="titled">
      <label class="switch">
        <input type="checkbox" role="switch" [checked]="!!design().clues" (change)="toggle()" />
        <span class="strong">{{ 'studio.clues.switch' | translate }}</span>
      </label>
      <app-help topic="clues" />
    </div>
    @if (design().clues) {
      <p class="small soft">{{ 'studio.clues.say' | translate }}</p>
      <div class="field" role="group" aria-labelledby="clue-comes">
        <span class="strong" id="clue-comes">{{ 'studio.clues.comes' | translate }}</span>
        <span class="seg">
          <button type="button" [attr.aria-pressed]="!design().replace" (click)="keep(true)">
            {{ 'studio.clues.keep' | translate }}
          </button>
          <button type="button" [attr.aria-pressed]="!!design().replace" (click)="keep(false)">
            {{ 'studio.clues.replace' | translate }}
          </button>
        </span>
      </div>
      @if (count() > 1) {
        <div class="steps">
          @for (value of values(); track $index) {
            <div class="field">
              <label [for]="'clue-points-' + $index">{{
                'studio.clues.points' | translate: { number: $index + 1 }
              }}</label>
              <input
                class="input"
                inputmode="numeric"
                [id]="'clue-points-' + $index"
                [value]="value"
                (input)="write($index + 1, $event)"
              />
            </div>
          }
        </div>
      }
    }
  `,
  styleUrls: ['./seg.css', './switch.css'],
  styles: `
    .titled {
      display: flex;
      align-items: center;
      gap: var(--space-1);
    }
    .switch {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: var(--size-target);
    }
    .steps {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
      align-items: end;
      gap: var(--space-3);
    }
    .input {
      width: 100%;
    }
    /* Too long to stand beside each other on a phone: then one under the other, each as wide. */
    .field .seg {
      align-self: start;
      max-width: 100%;
      border-radius: var(--radius-medium);
    }
    .field .seg button {
      flex: 1 0 auto;
    }
  `,
  host: { class: 'card stack tight' },
})
export class StudioClues {
  readonly design = model.required<Model>();
  /** How many steps the question has. */
  readonly count = input.required<number>();
  /** What the first step gives, which is the question's points. */
  readonly points = input.required<string>();
  readonly pointsChange = output<Event>();

  protected readonly values = computed(() => {
    const own = this.design().cluePoints ?? {};
    const suggested = stepPointsOf(this.design(), Number(this.points()) || 0, this.count());
    return [this.points(), ...suggested.map((value, index) => own[index + 2] ?? String(value))];
  });

  protected toggle(): void {
    const next = structuredClone(this.design());
    turnOn(next);
    this.design.set(next);
  }

  protected keep(all: boolean): void {
    const next = structuredClone(this.design());
    next.replace = !all;
    if (!all) {
      chooseStays(next);
    }
    this.design.set(next);
  }

  protected write(step: number, event: Event): void {
    if (step === 1) {
      this.pointsChange.emit(event);
      return;
    }
    const { value } = event.target as HTMLInputElement;
    this.design.update((now) => ({ ...now, cluePoints: { ...now.cluePoints, [step]: value } }));
  }
}
