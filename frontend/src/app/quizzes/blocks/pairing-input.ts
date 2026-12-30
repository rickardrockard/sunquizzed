import { Component, ElementRef, computed, inject, input } from '@angular/core';
import { FieldTree, FormField, ValidationError, applyEach, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { Item, items, solutionPairs } from '../../game/blocks/pairing';
import { Block } from '../../game/game-state';
import { Icon } from '../../ui/icon';
import { randomUuid } from '../../uuid';
import { InputBlock } from './block';
import { FieldErrors } from './field-errors';
import { textFaults } from './validators';

const MIN_PAIRS = 2;
const MAX_PAIRS = 6;
const MAX_ITEM = 60;
const SIDES = [
  { side: 'left', label: 'editor.pairs.left', named: 'editor.pairs.leftNamed' },
  { side: 'right', label: 'editor.pairs.right', named: 'editor.pairs.rightNamed' },
] as const;

export interface PairingAnswer {
  pairs: { left: Item; right: Item }[];
}

/** Ids are random: players see them, and they must not tell which belong together. */
const item = (): Item => ({ id: randomUuid(), text: '' });
const pair = () => ({ left: item(), right: item() });

/** As the server stores the right list, which hides the order it was written in. */
function byId(a: Item, b: Item): number {
  return a.id < b.id ? -1 : 1;
}

/** Two lists, written as the pairs that belong together. */
@Component({
  selector: 'app-pairing-editor',
  imports: [FieldErrors, FormField, Icon, TranslatePipe],
  template: `
    <fieldset
      class="stack tight"
      [attr.aria-describedby]="
        idPrefix() + '-pairs-help' + (listErrors().length ? ' ' + idPrefix() + '-pairs-error' : '')
      "
    >
      <legend class="label">{{ 'editor.pairs.heading' | translate }}</legend>
      <p class="soft small" [id]="idPrefix() + '-pairs-help'">
        {{ 'editor.pairs.help' | translate }}
      </p>
      <app-field-errors [errors]="listErrors()" [errorId]="idPrefix() + '-pairs-error'" />
      <div class="pair headings soft small" aria-hidden="true">
        <span class="left">{{ 'editor.pairs.left' | translate }}</span>
        <span class="right">{{ 'editor.pairs.right' | translate }}</span>
      </div>
      <!-- Over the values: the field of a removed pair must not be read, even to track it. -->
      @for (value of field().pairs().value(); track value.left.id; let i = $index) {
        <div class="pair">
          <span class="number" aria-hidden="true">{{ i + 1 }}</span>
          @for (column of sides; track column.side) {
            @let side = column.side;
            @let text = field().pairs[i][side].text;
            @let id = idPrefix() + '-' + side + '-' + i;
            <div [class]="side">
              <label class="caption soft small" [for]="id">
                <span aria-hidden="true">{{ column.label | translate }}</span>
                <span class="visually-hidden">{{
                  column.named | translate: { number: i + 1 }
                }}</span>
              </label>
              <input
                class="input"
                type="text"
                autocomplete="off"
                aria-required="true"
                [id]="id"
                [formField]="text"
                [attr.aria-invalid]="errors(text).length > 0"
                [attr.aria-describedby]="errors(text).length ? id + '-error' : null"
              />
              <app-field-errors [errors]="errors(text)" [errorId]="id + '-error'" />
            </div>
          }
          @if (count() > min) {
            <button
              type="button"
              class="button quiet square remove"
              [attr.aria-label]="'editor.pairs.remove' | translate: { number: i + 1 }"
              (click)="remove(i)"
            >
              <app-icon name="trash" />
            </button>
          }
        </div>
      }
      <div class="row">
        <button
          type="button"
          class="button add"
          [attr.aria-disabled]="count() >= max"
          [attr.aria-describedby]="count() >= max ? idPrefix() + '-pairs-full' : null"
          (click)="add()"
        >
          <app-icon name="plus" />{{ 'editor.pairs.add' | translate }}
        </button>
        @if (count() >= max) {
          <span class="soft small" [id]="idPrefix() + '-pairs-full'">{{
            'editor.pairs.full' | translate: { max }
          }}</span>
        }
      </div>
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0;
    }
    .pair {
      display: grid;
      grid-template-columns: 1.5em minmax(0, 1fr) minmax(0, 1fr) var(--size-target);
      grid-template-areas: 'number left right remove';
      align-items: start;
      gap: var(--space-2);
    }
    .number {
      grid-area: number;
      align-self: start;
      line-height: var(--size-target);
    }
    .left {
      grid-area: left;
    }
    .right {
      grid-area: right;
    }
    .remove {
      grid-area: remove;
    }
    .input {
      width: 100%;
    }
    /* The headings over the columns say it; each field still has a name of its own. */
    .caption {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    /* Too narrow for two fields side by side: each pair is a box, with its fields named. */
    @container (max-width: 26rem) {
      .headings {
        display: none;
      }
      .pair {
        grid-template-columns: minmax(0, 1fr) var(--size-target);
        grid-template-areas:
          'number remove'
          'left left'
          'right right';
        padding: var(--space-2);
        border: var(--border-width) solid var(--color-line);
        border-radius: var(--radius-medium);
      }
      .caption {
        position: static;
        display: block;
        width: auto;
        height: auto;
        clip-path: none;
      }
    }
  `,
})
export class PairingEditor {
  readonly field = input.required<FieldTree<PairingAnswer>>();
  readonly definition = input.required<unknown>();
  readonly submitted = input.required<boolean>();
  readonly idPrefix = input.required<string>();

  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  protected readonly sides = SIDES;
  protected readonly min = MIN_PAIRS;
  protected readonly max = MAX_PAIRS;
  protected readonly count = computed(() => this.field().pairs().value().length);
  protected readonly listErrors = computed(() => {
    const state = this.field().pairs();
    return this.submitted() || state.dirty() ? state.errors() : [];
  });

  protected errors(field: FieldTree<string>) {
    const state = field();
    return this.submitted() || (state.touched() && state.dirty()) ? state.errors() : [];
  }

  protected add(): void {
    if (this.count() < MAX_PAIRS) {
      this.change((pairs) => [...pairs, pair()]);
      setTimeout(() => this.leftFields().at(-1)?.focus());
    }
  }

  protected remove(index: number): void {
    this.change((pairs) => pairs.filter((_, i) => i !== index));
    // The pressed button disappears with its pair.
    setTimeout(() => {
      const fields = this.leftFields();
      fields[Math.min(index, fields.length - 1)]?.focus();
    });
  }

  private leftFields(): HTMLInputElement[] {
    return [...this.host.querySelectorAll<HTMLInputElement>('.left input')];
  }

  private change(change: (pairs: PairingAnswer['pairs']) => PairingAnswer['pairs']): void {
    const state = this.field().pairs();
    state.value.update(change);
    state.markAsDirty();
  }
}

export const pairingInput: InputBlock<PairingAnswer> = {
  editor: PairingEditor,
  scoring: 'pair-match',
  marks: false,

  empty: () => ({ pairs: [pair(), pair()] }),

  carries: () => '',

  adapt: (_definition, answer) => answer,

  /** The right list comes sorted by id, so which belong together is in the scoring. */
  read(_definition, input, scoring) {
    const block = { block: 'pairing', ...(input as object | null) } as Block;
    const pairs =
      solutionPairs({ block: 'pair-match', ...(scoring as object | null) } as Block) ?? {};
    const right = new Map(items(block, 'right').map((value) => [value.id, value]));
    return {
      pairs: items(block, 'left').map((left) => ({
        left: { ...left },
        right: { ...(right.get(pairs[left.id]) ?? item()) },
      })),
    };
  },

  write: (_definition, { pairs }) => ({
    input: {
      left: pairs.map(({ left }) => ({ id: left.id, text: left.text })),
      right: pairs.map(({ right }) => ({ id: right.id, text: right.text })).sort(byId),
    },
    scoring: { pairs: Object.fromEntries(pairs.map(({ left, right }) => [left.id, right.id])) },
  }),

  schema(path, _definition, refused) {
    applyEach(path.pairs, (row) => {
      for (const { side } of SIDES) {
        validate(row[side].text, ({ value, valueOf }) => {
          return textFaults(value(), MAX_ITEM) ?? refused(`${side}:${valueOf(row[side].id)}`);
        });
      }
    });
    validate(path.pairs, () => {
      const errors: ValidationError[] = refused('pairs');
      return errors;
    });
  },

  faultKey(pointer, { pairs }) {
    if (/^\/(input(\/(left|right))?|scoring(\/pairs)?)$/.test(pointer)) {
      return 'pairs';
    }
    const [, side, index] = /^\/input\/(left|right)\/(\d+)(\/|$)/.exec(pointer) ?? [];
    if (side) {
      // The pointer is into the request, where the right list is sorted.
      const list = pairs.map((row) => row[side as 'left' | 'right']);
      const found = (side === 'right' ? list.sort(byId) : list)[Number(index)];
      return found ? `${side}:${found.id}` : null;
    }
    const left = /^\/scoring\/pairs\/([^/]+)$/.exec(pointer)?.[1];
    const row = pairs.find((other) => other.left.id === left);
    return row ? `right:${row.right.id}` : null;
  },

  valueOf({ pairs }, key) {
    if (key === 'pairs') {
      return pairs.map(({ left, right }) => [left.id, right.id]);
    }
    return pairs
      .flatMap(({ left, right }) => [
        { key: `left:${left.id}`, text: left.text },
        { key: `right:${right.id}`, text: right.text },
      ])
      .find((field) => field.key === key)?.text;
  },

  describe: (_definition, { pairs }) =>
    pairs.map(({ left, right }) => ({
      id: left.id,
      text: left.text,
      partner: right.text,
      fixed: false,
      correct: false,
    })),
};
