import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output, viewChild } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Target, markId } from '../../map/map';
import { ListItem } from '../../map/suggest';
import { SuggestField } from './suggest-field';

/**
 * Under a map with marks to name: the field for the chosen one, or what to do, and once closed what
 * was wrong and missed, or on the big screen what most did not know.
 */
@Component({
  selector: 'app-design-namer',
  imports: [NgTemplateOutlet, SuggestField, TranslatePipe],
  template: `
    <ng-template #list let-marks>
      @if (marks.length) {
        <p>
          <strong>{{ 'parts.wrong' | translate }}</strong>&ngsp;
          @for (mark of marks; track mark.id) {
            <span class="d-one"
              >✗ {{ mark.name }} ({{ 'parts.youWrote' | translate: { name: mark.wrote } }})</span
            >
          }
        </p>
      }
    </ng-template>
    @if (screen() === 'stage') {
      @if (closed()) {
        @if (marks().length === 1) {
          <p class="d-result">
            {{
              'parts.knew'
                | translate: { count: hardest()[0].count, total: total(), name: hardest()[0].name }
            }}
          </p>
        } @else {
          <p class="d-result">
            <strong>{{ 'parts.hardest' | translate: { total: total() } }}</strong>&ngsp;
            @for (mark of hardest(); track mark.id) {
              <span class="d-one">{{ mark.name }} {{ mark.count }}</span>
            }
          </p>
        }
      }
    } @else if (closed()) {
      <ng-container *ngTemplateOutlet="list; context: { $implicit: wrong() }" />
      @if (missed().length) {
        <p>
          <strong>{{ 'parts.missed' | translate }}</strong>&ngsp;
          @for (mark of missed(); track mark.id) {
            <span class="d-one">– {{ mark.name }}</span>
          }
        </p>
      }
    } @else if (!locked()) {
      @if (items(); as items) {
        @if (chosen(); as chosen) {
          <app-suggest-field
            [id]="'name-' + askId()"
            [subject]="chosen"
            [shownLabel]="false"
            [items]="items"
            [value]="named()[chosen] ?? null"
            [answers]="true"
            [waits]="instant()"
            (chosen)="take.emit($event)"
            (left)="back.emit()"
          />
          <div class="d-row">
            <button
              type="button"
              class="button quiet"
              (mousedown)="$event.preventDefault()"
              (click)="field()?.settle(); back.emit()"
            >
              {{ 'parts.back' | translate }}
            </button>
            @if (named()[chosen]) {
              <button
                type="button"
                class="button quiet"
                (mousedown)="$event.preventDefault()"
                (click)="take.emit(null); back.emit()"
              >
                {{ 'parts.unname' | translate }}
              </button>
            }
          </div>
        } @else {
          <div class="d-row">
            <!-- Told at once: what was wrong, the latest first, takes the prompt's place. -->
            <div [class.d-told]="instant()">
              @if (instant() && toldWrong().length) {
                <ng-container *ngTemplateOutlet="list; context: { $implicit: toldWrong() }" />
              } @else {
                <p class="soft">
                  {{ (left() ? 'parts.press' : 'parts.allNamed') | translate }}
                  @if (fixed().length) {
                    <span class="d-fixed"
                      >✓ {{ 'parts.fixed' | translate: { count: fixed().length } }}</span
                    >
                  }
                </p>
              }
            </div>
            @if (left()) {
              <button type="button" class="button d-next" (click)="next.emit()">
                {{ 'parts.next' | translate }}
              </button>
            }
          </div>
        }
      } @else if (failed()) {
        <p class="banner error" role="alert">{{ 'parts.listFailed' | translate }}</p>
        <button type="button" class="button wide" (click)="retry.emit()">
          {{ 'media.retry' | translate }}
        </button>
      } @else {
        <p class="soft" role="status">{{ 'start.loading' | translate }}</p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    p {
      margin: 0;
    }
    .d-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      min-height: var(--size-target);
    }
    .d-row .button {
      flex: none;
      white-space: nowrap;
    }
    app-suggest-field + .d-row {
      margin-top: var(--space-1);
    }
    /* A press on the map leads back, and typing over a name takes it away. */
    :host-context(.d-low) .d-row {
      display: none;
    }
    .d-told {
      flex: 1;
      min-width: 0;
      height: var(--size-target);
      overflow-y: auto;
      font-size: var(--text-small);
      line-height: 1.4;
    }
    .d-fixed {
      display: block;
    }
    .d-result {
      text-align: center;
    }
    .d-one {
      display: inline-block;
      margin-inline-start: 0.6em;
    }
  `,
})
export class DesignNamer {
  readonly askId = input.required<string>();
  readonly marks = input.required<Target[]>();
  readonly screen = input.required<'stage' | 'phone'>();
  readonly named = input<Record<string, string>>({});
  readonly items = input<ListItem[] | null>(null);
  /** The list did not come. */
  readonly failed = input(false);
  readonly retry = output<void>();
  /** The mark that is being named. */
  readonly chosen = input<string | null>(null);
  readonly locked = input(false);
  /** The marks that were right from before. */
  readonly fixed = input<string[]>([]);
  readonly closed = input(false);
  /** Right or wrong is told as soon as a mark is named. */
  readonly instant = input(false);
  /** Told right or wrong while open: the share of each, and what is right. */
  readonly shares = input<Record<string, number>>({});
  readonly told = input<Record<string, string>>({});
  readonly counts = input<Record<string, number>>();
  readonly total = input(0);
  /** The name of a mark itself. */
  readonly nameOf = input.required<(id: string) => string>();

  readonly take = output<string | null>();
  readonly next = output<void>();
  readonly back = output<void>();

  protected readonly field = viewChild(SuggestField);
  private readonly language = inject(TranslateService).currentLang;
  /** By the page's language: in Swedish Österrike comes last. */
  private readonly byName = computed(() => {
    const order = new Intl.Collator(this.language() ?? 'en');
    return (a: { name: string }, b: { name: string }) => order.compare(a.name, b.name);
  });

  private readonly all = computed(() =>
    this.marks().map((mark) => {
      const id = markId(mark);
      return { id, name: this.nameOf()(id), given: this.named()[id] };
    }),
  );
  protected readonly left = computed(() => this.all().some(({ given }) => given === undefined));
  protected readonly wrong = computed(() =>
    this.all()
      .filter(({ id, given }) => given !== undefined && given !== id)
      .map((mark) => ({ ...mark, wrote: this.nameOf()(mark.given) }))
      .sort(this.byName()),
  );
  /** While open: those told wrong, each by what is right. */
  protected readonly toldWrong = computed(() =>
    Object.entries(this.shares())
      .filter(([id, share]) => share === 0 && this.named()[id] !== undefined)
      .map(([id]) => ({
        id,
        name: this.nameOf()(this.told()[id] ?? id),
        wrote: this.nameOf()(this.named()[id]),
      }))
      .reverse(),
  );
  protected readonly missed = computed(() =>
    this.all()
      .filter(({ given }) => given === undefined)
      .sort(this.byName()),
  );
  /** The five that the fewest knew. */
  protected readonly hardest = computed(() =>
    this.all()
      .map((mark) => ({ ...mark, count: this.counts()?.[mark.id] ?? 0 }))
      .sort((a, b) => a.count - b.count || this.byName()(a, b))
      .slice(0, 5),
  );

  focus(): void {
    this.field()?.focus();
  }
}
