import { Component, computed, effect, inject, input, model, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { markId } from '../../map/map';
import { MapData } from '../../map/map-data';
import { ListItem, suggest } from '../../map/suggest';
import { Icon } from '../../ui/icon';
import { Field, MAX_FIELD, Model, PARTLY_FROM, askedMaps, blocks, limits, lines } from './model';
import { Sets } from './sets';
import { Help } from '../../help/help';

/** A field to type in: what is typed, and what of it is right. */
@Component({
  selector: 'app-studio-field',
  imports: [Help, Icon, TranslatePipe],
  template: `
    @let at = blockId();
    @let field = settings();
    <div class="ask how" role="group" [attr.aria-label]="'studio.field.how' | translate">
      <span class="strong">{{ 'studio.field.how' | translate }}</span>
      <app-help topic="typing" />
      <span class="seg">
        @for (how of hows; track how) {
          <button type="button" [attr.aria-pressed]="field.how === how" (click)="set('how', how)">
            {{ 'studio.field.' + how | translate }}
          </button>
        }
      </span>
    </div>
    @if (field.how === 'number') {
      <div class="pair">
        <div class="field">
          <label [for]="'value-' + at">{{ 'studio.field.value' | translate }}</label>
          <input
            class="input value"
            [id]="'value-' + at"
            inputmode="decimal"
            [value]="field.value"
            (input)="write('value', $event)"
          />
        </div>
        <div class="field">
          <label [for]="'unit-' + at">{{ 'studio.field.unit' | translate }}</label>
          <input
            class="input unit"
            [id]="'unit-' + at"
            autocomplete="off"
            [maxLength]="max.unit"
            [placeholder]="'studio.field.unitHint' | translate"
            [value]="field.unit"
            (input)="write('unit', $event)"
          />
        </div>
      </div>
      <div class="pair">
        <div class="field">
          <span class="labelled">
            <label [for]="'full-' + at">{{ 'studio.field.full' | translate }}</label>
            <app-help topic="near" />
          </span>
          <input
            class="input full"
            [id]="'full-' + at"
            inputmode="decimal"
            [value]="distances().full"
            (input)="write('full', $event)"
          />
        </div>
        @if (partly()) {
          <div class="field">
            <label [for]="'none-' + at">{{ 'studio.field.none' | translate }}</label>
            <input
              class="input none"
              [id]="'none-' + at"
              inputmode="decimal"
              [value]="distances().none"
              (input)="write('none', $event)"
            />
          </div>
        }
      </div>
    } @else if (field.how === 'text') {
      <div class="field">
        <label [for]="'texts-' + at">{{ 'studio.field.texts' | translate }}</label>
        <textarea
          class="input texts"
          rows="2"
          [id]="'texts-' + at"
          [value]="field.texts"
          (input)="write('texts', $event)"
        ></textarea>
        <p class="small soft">{{ 'studio.field.textsSay' | translate }}</p>
      </div>
    } @else {
      <div class="field">
        <label [for]="'list-' + at">{{ 'studio.field.listLabel' | translate }}</label>
        <select class="input list" [id]="'list-' + at" (change)="choose($event)">
          @for (list of ['countries', 'places']; track list) {
            <option [value]="list" [selected]="field.list === list">
              {{ 'studio.field.of.' + list | translate }}
            </option>
          }
          <!-- Before the countries' regions, which are many. -->
          <option value="own" [selected]="field.list === 'own'">
            {{ 'studio.field.of.own' | translate }}
          </option>
          <optgroup [label]="'studio.set.regions' | translate">
            @for (country of divided(); track country.id) {
              @let value = 'regions/' + country.id;
              <option [value]="value" [selected]="field.list === value">
                {{ 'studio.set.regionsOf' | translate: { of: country.name } }}
              </option>
            }
          </optgroup>
        </select>
      </div>
      @if (field.list === 'own') {
        <div class="field">
          <label [for]="'own-' + at">{{ 'studio.field.own' | translate }}</label>
          <textarea
            class="input own"
            rows="4"
            [id]="'own-' + at"
            [value]="field.own"
            (input)="write('own', $event)"
          ></textarea>
        </div>
      }
      <div class="field">
        <label [for]="'right-' + at">{{ 'studio.field.right' | translate }}</label>
        <ul class="chips">
          @for (item of chosen(); track item.id) {
            <li>
              <button
                type="button"
                class="chip"
                [attr.aria-label]="'studio.map.unmark' | translate: { name: item.name }"
                (click)="unright(item.id)"
              >
                {{ item.name }}<app-icon name="cross" />
              </button>
            </li>
          }
        </ul>
        <input
          class="input find"
          [id]="'right-' + at"
          autocomplete="off"
          [placeholder]="'studio.field.findHint' | translate"
          [value]="written()"
          (input)="written.set($any($event.target).value)"
          (keydown.enter)="$event.preventDefault(); found().length && take(found()[0].id)"
        />
        <ul class="found">
          @for (item of found(); track item.id) {
            <li>
              <button type="button" (click)="take(item.id)">
                <strong>{{ item.name }}</strong>
                @if (item.where) {
                  <span class="small soft">{{ item.where }}</span>
                }
              </button>
            </li>
          }
        </ul>
        <p class="small soft">{{ 'studio.field.listSay' | translate }}</p>
        @if (failed()) {
          <p class="banner error" role="alert">
            <app-icon name="alert" /><span>{{ 'studio.map.failed' | translate }}</span>
          </p>
          <button type="button" class="button retry" (click)="attempt.set(attempt() + 1)">
            {{ 'errors.retry' | translate }}
          </button>
        }
      </div>
    }
  `,
  styleUrls: ['./map-panel.css', './seg.css'],
})
export class StudioField {
  readonly design = model.required<Model>();
  readonly blockId = input.required<string>();
  readonly points = input.required<number>();

  private readonly data = inject(MapData);
  private readonly sets = inject(Sets);
  private readonly language = inject(TranslateService).currentLang;

  protected readonly max = MAX_FIELD;
  protected readonly hows = ['text', 'number', 'list'] as const;
  protected readonly settings = computed(
    () => blocks(this.design()).find((block) => block.id === this.blockId())!.field!,
  );
  protected readonly distances = computed(() => limits(this.settings(), this.language() ?? 'en'));
  protected readonly partly = computed(() => this.points() === 0 || this.points() >= PARTLY_FROM);

  /** All there is to choose from in the list of the map that is chosen. */
  private readonly listed = signal<ListItem[]>([]);
  protected readonly failed = signal(false);
  protected readonly attempt = signal(0);
  protected readonly written = signal('');

  private readonly list = computed(() => {
    const { how, list } = this.settings();
    return how === 'list' && list !== 'own' ? list : null;
  });
  private readonly items = computed(() =>
    this.settings().list === 'own'
      ? lines(this.settings().own).map((text) => ({ id: text, name: text }))
      : this.listed(),
  );
  protected readonly divided = computed(() => {
    const language = this.language() ?? 'en';
    return this.sets
      .divided()
      .map((id) => ({ id, name: this.data.nameOf(id) || id }))
      .sort((a, b) => a.name.localeCompare(b.name, language));
  });
  protected readonly chosen = computed(() => {
    const names = new Map(this.items().map((item) => [item.id, item.name]));
    return this.settings()
      .items.filter((id) => names.has(id))
      .map((id) => ({ id, name: names.get(id)! }));
  });
  /** With nothing written, what is marked on a map of the question. */
  protected readonly found = computed((): ListItem[] => {
    const items = this.items();
    const written = this.written();
    const right = new Set(this.settings().items);
    let found: ListItem[];
    if (written.trim()) {
      found = suggest(items, written, this.language() ?? 'en');
    } else {
      const marked = askedMaps(this.design())
        .concat(blocks(this.design()).filter((block) => block.block === 'map'))
        .flatMap(({ map }) => this.sets.expand(map!))
        .map(markId);
      found = [...new Set(marked)]
        .flatMap((id) => items.find((item) => item.id === id) ?? [])
        .slice(0, 4);
    }
    return found.filter((item) => !right.has(item.id));
  });

  constructor() {
    effect(() => {
      this.attempt();
      this.sets.load().catch(() => this.failed.set(true));
    });
    effect(() => {
      this.language();
      this.attempt();
      const list = this.list();
      this.listed.set([]);
      if (list) {
        this.data.items([list]).then(
          (items) => {
            if (this.list() === list) {
              this.failed.set(false);
              this.listed.set(items);
            }
          },
          () => this.failed.set(true),
        );
      }
    });
  }

  protected set<K extends keyof Field>(key: K, value: Field[K]): void {
    this.change((field) => (field[key] = value));
  }

  protected write(key: 'value' | 'unit' | 'full' | 'none' | 'texts' | 'own', event: Event): void {
    this.set(key, (event.target as HTMLInputElement).value);
  }

  protected choose(event: Event): void {
    const list = (event.target as HTMLSelectElement).value;
    this.change((field) => Object.assign(field, { list, items: [] }));
  }

  protected take(id: string): void {
    if (this.settings().items.length < MAX_FIELD.right) {
      this.change((field) => (field.items = [...field.items, id]));
    }
    this.written.set('');
  }

  protected unright(id: string): void {
    this.change((field) => (field.items = field.items.filter((other) => other !== id)));
  }

  private change(edit: (field: Field) => unknown): void {
    const design = structuredClone(this.design());
    edit(blocks(design).find((block) => block.id === this.blockId())!.field!);
    this.design.set(design);
  }
}
