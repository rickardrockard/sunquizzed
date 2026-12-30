import { Component, computed, inject, input, model } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  MAX_SCALE,
  Model,
  PARTLY_FROM,
  Scale,
  blocks,
  ruleOf,
  scaleLimits,
  ungrouped,
} from './model';

/** The ends of a scale, and under "More" how the steps grow and how near is right. */
@Component({
  selector: 'app-studio-scale',
  imports: [TranslatePipe],
  template: `
    @let at = blockId();
    @let scale = settings();
    <div class="ask how" role="group" [attr.aria-label]="'studio.scale.between' | translate">
      <span class="strong">{{ 'studio.scale.between' | translate }}</span>
      <span class="seg">
        @for (words of [false, true]; track words) {
          <button
            type="button"
            [attr.aria-pressed]="scale.words === words"
            (click)="set('words', words)"
          >
            {{ (words ? 'studio.scale.words' : 'studio.scale.numbers') | translate }}
          </button>
        }
      </span>
    </div>
    @if (scale.words) {
      <div class="pair">
        @for (end of ['low', 'high']; track end) {
          <div class="field">
            <label [for]="end + at">{{ 'studio.scale.' + end | translate }}</label>
            <input
              class="input"
              [id]="end + at"
              autocomplete="off"
              [maxLength]="max.word"
              [value]="end === 'low' ? scale.low : scale.high"
              (input)="write($any(end), $event)"
            />
          </div>
        }
      </div>
      <p class="small soft">
        {{ 'studio.scale.order' | translate: { low: scale.low || '…' } }}
      </p>
    } @else {
      <div class="pair">
        @for (end of ['min', 'max']; track end) {
          <div class="field">
            <label [for]="end + at">{{ 'studio.scale.' + end | translate }}</label>
            <input
              class="input"
              [id]="end + at"
              inputmode="decimal"
              [value]="end === 'min' ? scale.min : scale.max"
              (input)="write($any(end), $event)"
            />
          </div>
        }
        <div class="field">
          <label [for]="'unit' + at">{{ 'studio.field.unit' | translate }}</label>
          <input
            class="input"
            [id]="'unit' + at"
            autocomplete="off"
            [maxLength]="max.unit"
            [value]="scale.unit"
            (input)="write('unit', $event)"
          />
        </div>
      </div>
      <details>
        <summary>{{ 'studio.scale.more' | translate }}</summary>
        <div class="stack tight">
          <label class="check">
            <input
              type="checkbox"
              role="switch"
              [checked]="scale.growing"
              (change)="set('growing', !scale.growing)"
            />
            {{ 'studio.scale.growing' | translate }}
          </label>
          <div class="ask" role="group" [attr.aria-label]="'studio.scale.rule' | translate">
            <span class="strong">{{ 'studio.scale.rule' | translate }}</span>
            <span class="seg">
              @for (rule of ['near', 'order']; track rule) {
                <button
                  type="button"
                  [attr.aria-pressed]="scale.rule === rule"
                  (click)="set('rule', $any(rule))"
                >
                  {{ 'studio.scale.' + rule + 'Rule' | translate }}
                </button>
              }
            </span>
          </div>
          @if (near()) {
            <div class="pair">
              @for (key of partly() ? ['full', 'none'] : ['full']; track key) {
                <div class="field">
                  <label [for]="key + at">
                    {{ 'studio.field.' + key | translate
                    }}{{ scale.growing ? ' (%)' : scale.unit ? ' (' + scale.unit + ')' : '' }}
                  </label>
                  <input
                    class="input"
                    [id]="key + at"
                    inputmode="decimal"
                    [value]="key === 'full' ? distances().full : distances().none"
                    (input)="write($any(key), $event)"
                  />
                </div>
              }
            </div>
          }
        </div>
      </details>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
    }
    .ask,
    .pair,
    .check {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    .pair .field {
      flex: 1 1 6rem;
    }
    summary {
      min-height: 2.75rem;
      align-content: center;
      cursor: pointer;
      font-weight: var(--font-weight-strong);
    }
  `,
  styleUrls: ['./seg.css', './switch.css'],
})
export class StudioScale {
  readonly design = model.required<Model>();
  readonly blockId = input.required<string>();
  readonly points = input.required<number>();

  private readonly language = inject(TranslateService).currentLang;
  protected readonly max = MAX_SCALE;
  protected readonly settings = computed(
    () => blocks(this.design()).find((block) => block.id === this.blockId())!.scale!,
  );
  protected readonly near = computed(() => ruleOf(this.settings()) === 'near');
  protected readonly distances = computed(() => scaleLimits(this.settings(), this.points()));
  protected readonly partly = computed(() => this.points() === 0 || this.points() >= PARTLY_FROM);

  protected set<K extends keyof Scale>(key: K, value: Scale[K]): void {
    const design = structuredClone(this.design());
    blocks(design).find((block) => block.id === this.blockId())!.scale![key] = value;
    this.design.set(design);
  }

  protected write(key: 'min' | 'max' | 'unit' | 'low' | 'high' | 'full' | 'none', event: Event) {
    const { value } = event.target as HTMLInputElement;
    const text = key === 'unit' || key === 'low' || key === 'high';
    this.set(key, text ? value : ungrouped(value, this.language()));
  }
}
