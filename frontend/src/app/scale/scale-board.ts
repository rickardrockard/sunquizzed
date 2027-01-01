import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { fitting, measured, ranks, ruler, written } from './ruler';
import { ScaleBlock, ScaleClosed, ScaleGiven, ScaleRule, ScaleThing } from './scale';
import { useScaleTexts } from './texts';
import { ThingName } from './thing-name';

/**
 * A scale lying down, for the big screen: the things above it while the question is open, and once
 * closed a line for each thing, with where everyone placed it and what is right.
 */
@Component({
  selector: 'app-scale-board',
  imports: [ThingName, TranslatePipe],
  template: `
    <div class="board">
      @if (closed()) {
        <ul class="rows">
          @for (row of rows(); track row.thing.id) {
            <li class="row">
              <div class="name">
                @if (row.rank) {
                  <strong>{{ row.rank }}.</strong>
                }
                <app-thing-name [thing]="row.thing" [number]="row.number" />
              </div>
              <div class="strip" aria-hidden="true">
                @for (at of row.dots; track $index) {
                  <span class="dot" [style.left.%]="at"></span>
                }
                @if (row.right !== null) {
                  <span class="truth" [style.left.%]="row.right"></span>
                }
              </div>
              <strong class="is">{{ row.value }}</strong>
            </li>
          }
        </ul>
      } @else {
        <ul class="pool">
          @for (thing of things(); track thing.id) {
            <li class="thing" [class.unseen]="thing.hidden">
              <app-thing-name [thing]="thing" [number]="$index + 1" />
            </li>
          }
        </ul>
      }
      <div class="foot" [class.under]="closed()">
        <div
          #axis
          class="axis"
          [class.stacked]="shown().at(-1)?.below"
          role="img"
          [attr.aria-label]="'scale.line' | translate: ends()"
        >
          @for (tick of shown(); track $index) {
            <span
              class="mark"
              [class.first]="$first"
              [class.last]="$last"
              [class.below]="tick.below"
              [style.left.%]="tick.at"
              >{{ tick.text }}</span
            >
          }
        </div>
      </div>
      @if (closed() && given(); as given) {
        <p class="sum">
          @if (given.length) {
            {{ 'scale.allRight' | translate: { right: allRight(), count: given.length } }}
          } @else {
            {{ 'scale.nobody' | translate }}
          }
        </p>
      }
    </div>
  `,
  styleUrl: './scale-board.css',
})
export class ScaleBoard {
  readonly scale = input.required<ScaleBlock>();
  readonly rule = input.required<ScaleRule>();
  readonly things = input.required<ScaleThing[]>();
  readonly closed = input<ScaleClosed>();
  /**
   * Everyone's places, once closed, with how right each was; left out where they are not known, as
   * in the history.
   */
  readonly given = input<(ScaleGiven & { share?: number })[]>();

  private readonly translate = inject(TranslateService);
  private readonly language = computed(() => this.translate.currentLang() ?? 'en');
  protected readonly ruler = computed(() => ruler(this.scale()));

  protected readonly ticks = computed(() => {
    const scale = this.scale();
    if (this.ruler().words) {
      return [
        { at: 0, text: scale.low },
        { at: 100, text: scale.high },
      ];
    }
    return this.ruler().ticks.map((value, index, all) => ({
      at: 100 * this.ruler().position(value),
      text:
        index === all.length - 1
          ? measured(value, this.language(), scale)
          : written(value, this.language(), scale),
    }));
  });

  private readonly axis = viewChild.required<ElementRef<HTMLElement>>('axis');
  /** The axis's width in ems, once it has one. */
  private readonly width = signal(0);
  protected readonly shown = computed(() => fitting(this.ticks(), this.width()));

  protected readonly ends = computed(() => ({
    low: this.ticks()[0]?.text,
    high: this.ticks().at(-1)?.text,
  }));

  protected readonly rows = computed(() => {
    const closed = this.closed();
    if (!closed) {
      return [];
    }
    const measure = this.ruler();
    const order = this.rule() === 'order';
    const rank = order ? ranks(closed.values, measure.falling) : {};
    const at = (value: number) => 100 * measure.position(value);
    return this.things()
      .map((thing, index) => {
        const right = closed.values[thing.id];
        return {
          thing,
          number: index + 1,
          rank: rank[thing.id],
          sort: measure.falling ? -right : right,
          right: measure.words ? null : at(right),
          value: measure.words ? '' : measured(right, this.language(), this.scale()),
          dots: (this.given() ?? []).flatMap((one) =>
            one.places[thing.id] === undefined ? [] : [at(one.places[thing.id])],
          ),
        };
      })
      .sort((a, b) => a.sort - b.sort);
  });

  protected readonly allRight = computed(
    () => (this.given() ?? []).filter((one) => one.share === 1).length,
  );

  constructor() {
    useScaleTexts();
    const destroyed = inject(DestroyRef);
    afterNextRender(() => {
      const axis = this.axis().nativeElement;
      const measure = () =>
        this.width.set(axis.clientWidth / (parseFloat(getComputedStyle(axis).fontSize) || 16));
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(measure);
        observer.observe(axis);
        destroyed.onDestroy(() => observer.disconnect());
      }
    });
  }
}
