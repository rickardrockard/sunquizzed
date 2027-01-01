import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Points } from '../format';
import { Ask, Design } from './design';
import { askParts, fieldName, ownPoints } from './parts';
import { useDesignTexts } from './texts';

/**
 * What the list calls an ask: a field by the host's words where there are any, else by its kind,
 * with its number among them.
 */
function nameOf(design: Design, ask: Ask): { key: string; number: number; name: string | null } {
  const areas = design.rows.flat();
  const sorts = (ask: Ask) => !!ask.to?.some((id) => areas.some((area) => area.id === id));
  const kind = (ask: Ask) => (ask.do === 'drag' && sorts(ask) ? 'sort' : ask.do);
  const alike = design.asks.filter((other) => kind(other) === kind(ask));
  const number = alike.length > 1 ? alike.indexOf(ask) + 1 : 0;
  const name = ask.do === 'type' ? fieldName(design, ask) : null;
  return { key: `worth.${kind(ask)}`, number, name };
}

/**
 * What the answers of a question with points of its own can give, as players are told before they
 * answer (ADR 0036). Nothing for any other question.
 */
@Component({
  selector: 'app-worth',
  imports: [NgTemplateOutlet, Points, TranslatePipe],
  template: `
    @if (list(); as list) {
      @if (list.items.length > folds && !whole()) {
        <!-- A long list would push the question off a small screen. -->
        <details>
          <summary class="strong">
            {{ 'worth.upTo' | translate: { points: (list.most | points) } }}
          </summary>
          <ng-container [ngTemplateOutlet]="items" />
        </details>
      } @else {
        <div class="line">
          <p class="strong">{{ list.head | translate }}</p>
          <ng-container [ngTemplateOutlet]="items" />
        </div>
      }
      <ng-template #items>
        <!-- The role, as some browsers drop it from a list that is not drawn as one. -->
        <ul role="list">
          @for (item of list.items; track $index) {
            <li>
              @if (item.name) {
                <span class="verbatim">{{ item.name }}</span>:
              } @else {
                {{ item.key | translate: item }}{{ item.number ? ' ' + item.number : '' }}:
              }
              <strong>{{
                (item.points === 1 ? 'worth.pointOne' : 'worth.points')
                  | translate: { points: (item.points | points) }
              }}</strong>
              @if (item.each) {
                {{ 'worth.each' | translate }}
              }
            </li>
          }
        </ul>
      </ng-template>
    }
  `,
  styles: `
    :host {
      display: block;
      font-size: var(--text-small);
    }
    :host:empty {
      display: none;
    }
    li {
      overflow-wrap: anywhere;
    }
    li strong {
      white-space: nowrap;
    }
    p {
      margin: 0;
    }
    summary {
      min-height: var(--size-target);
      align-content: center;
      cursor: pointer;
    }
    /* The heading and what it heads on one line where they fit: a question needs the height. */
    .line {
      display: flex;
      flex-wrap: wrap;
      justify-content: var(--worth-justify, flex-start);
      gap: 0 var(--space-4);
    }
    .line ul {
      display: contents;
    }
    ul {
      display: flex;
      flex-wrap: wrap;
      justify-content: var(--worth-justify, flex-start);
      gap: 0 var(--space-4);
      margin: 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class Worth {
  readonly design = input.required<Design>();
  /** What an ask without points of its own gives for each right part. */
  readonly maxPoints = input.required<number>();
  /** All of a long list at once: on the big screen, which nobody presses. */
  readonly whole = input(false);
  protected readonly folds = 6;

  protected readonly list = computed(() => {
    const design = this.design();
    if (!ownPoints(design)) {
      return null;
    }
    const max = this.maxPoints();
    const items = design.pointsByCount
      ? design.pointsByCount.map((points, i) => ({
          key: 'worth.count',
          count: i + 1,
          number: 0,
          name: null,
          points,
          each: false,
        }))
      : design.asks.map((ask) => ({
          ...nameOf(design, ask),
          count: 0,
          points: ask.points ?? max,
          // The marks of a map that is still hidden are not there yet: it says it from the start.
          each: ask.do === 'name' || askParts(design, ask) > 1,
        }));
    const head = design.pointsByCount ? 'worth.byCount' : 'worth.byAsk';
    return { head, items, most: design.pointsByCount?.at(-1) ?? 0 };
  });

  constructor() {
    useDesignTexts();
  }
}
