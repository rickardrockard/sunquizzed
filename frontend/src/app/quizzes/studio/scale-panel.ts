import { Component, computed, inject, input, model } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MAX_SCALE, Model, PARTLY_FROM, Scale, blocks, ruleOf, scaleLimits } from './model';
import { Help } from '../../help/help';
import { YearInput } from './year-input';

/** The ends of a scale, and under "More" how the steps grow and how near is right. */
@Component({
  selector: 'app-studio-scale',
  imports: [Help, TranslatePipe, YearInput],
  template: `
    @let at = blockId();
    @let scale = settings();
    <div class="ask how" role="group" [attr.aria-label]="'studio.scale.between' | translate">
      <span class="strong">{{ 'studio.scale.between' | translate }}</span>
      <span class="seg">
        @for (kind of kinds; track kind.id) {
          <button type="button" [attr.aria-pressed]="kind.id === between()" (click)="use(kind.id)">
            {{ kind.name | translate }}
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
            @if (scale.years) {
              <app-year-input
                [inputId]="end + at"
                [value]="end === 'min' ? scale.min : scale.max"
                [label]="'studio.scale.' + end | translate"
                (changed)="set($any(end), $event)"
              />
            } @else {
              <input
                class="input"
                [id]="end + at"
                inputmode="decimal"
                [value]="end === 'min' ? scale.min : scale.max"
                (input)="write($any(end), $event)"
              />
            }
          </div>
        }
        @if (!scale.years) {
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
        }
      </div>
      <details>
        <summary>{{ 'studio.scale.more' | translate }}</summary>
        <div class="stack tight">
          @if (!scale.years) {
            <label class="check">
              <input
                type="checkbox"
                role="switch"
                [checked]="scale.growing"
                (change)="set('growing', !scale.growing)"
              />
              {{ 'studio.scale.growing' | translate }}
            </label>
          }
          <div class="ask" role="group" [attr.aria-label]="'studio.scale.rule' | translate">
            <span class="strong">{{ 'studio.scale.rule' | translate }}</span>
            <app-help topic="scale" />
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
                  <span class="labelled">
                    <label [for]="key + at">
                      {{ 'studio.field.' + key | translate }}{{ suffix() }}
                    </label>
                    @if (key === 'full') {
                      <app-help topic="near" />
                    }
                  </span>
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
    /* A label with its question mark is higher: the inputs beside it stay level. */
    .labelled {
      display: flex;
      align-items: center;
      gap: var(--space-1);
    }
    .pair {
      align-items: flex-end;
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
  protected readonly kinds = [
    { id: 'numbers', name: 'studio.scale.numbers' },
    { id: 'years', name: 'studio.scale.years' },
    { id: 'words', name: 'studio.scale.words' },
  ] as const;
  protected readonly between = computed(() => {
    const { words, years } = this.settings();
    return words ? 'words' : years ? 'years' : 'numbers';
  });
  /** What the distances are given in, beside their labels. */
  protected readonly suffix = computed(() => {
    const scale = this.settings();
    if (scale.years) {
      return '';
    }
    return scale.growing ? ' (%)' : scale.unit ? ` (${scale.unit})` : '';
  });
  protected readonly near = computed(() => ruleOf(this.settings()) === 'near');
  protected readonly distances = computed(() =>
    scaleLimits(this.settings(), this.points(), this.language() ?? 'en'),
  );
  protected readonly partly = computed(() => this.points() === 0 || this.points() >= PARTLY_FROM);

  protected use(kind: 'numbers' | 'years' | 'words'): void {
    this.change((scale) =>
      Object.assign(scale, { words: kind === 'words', years: kind === 'years' }),
    );
  }

  protected set<K extends keyof Scale>(key: K, value: Scale[K]): void {
    this.change((scale) => (scale[key] = value));
  }

  private change(edit: (scale: Scale) => unknown): void {
    const design = structuredClone(this.design());
    edit(blocks(design).find((block) => block.id === this.blockId())!.scale!);
    this.design.set(design);
  }

  protected write(key: 'min' | 'max' | 'unit' | 'low' | 'high' | 'full' | 'none', event: Event) {
    this.set(key, (event.target as HTMLInputElement).value);
  }
}
