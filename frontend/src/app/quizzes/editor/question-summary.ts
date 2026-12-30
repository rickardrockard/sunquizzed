import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Ask, DesignBlock, TypedRight } from '../../game/design/design';
import { Target } from '../../map/map';
import { Timing } from '../../game/game-state';
import { MapData, countryOf } from '../../map/map-data';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { OrStored } from '../blocks/or-stored';
import { MediaPreview } from '../media/media-preview';
import { canEditQuestion, contentBlock, inputBlock, plainText } from '../blocks/registry';
import { Question, QuestionType } from '../quiz-api';
import { MapSet, MapSettings } from '../studio/model';
import { Sets } from '../studio/sets';

type SummaryBlock = DesignBlock & { set?: MapSet };

/** A question as it is stored, with the correct answers named in words. */
@Component({
  selector: 'app-question-summary',
  imports: [AnswerMark, Icon, MediaPreview, OrStored, TranslatePipe],
  template: `
    @let type = definition();
    <p class="soft small">
      @if (number() !== null) {
        {{ 'editor.question' | translate: { number: number() } }} ·
      }
      @if (question().design) {
        {{ 'editor.designed' | translate }} ·
      }
      @if (type) {
        @let key = 'questionType.' + type.id + '.name';
        {{ key | translate | orStored: key : type.name }} ·
      }
      @switch (question().timing ?? quizTiming()) {
        @case ('none') {
          {{ 'editor.noLimit' | translate }}
        }
        @case ('limit') {
          {{ 'editor.secondsNoBonus' | translate: { seconds: question().timeLimitSeconds } }}
        }
        @default {
          {{ 'editor.seconds' | translate: { seconds: question().timeLimitSeconds } }}
        }
      }
      ·
      {{
        (question().maxPoints === 1 ? 'editor.pointOne' : 'editor.pointsOf') | translate: points()
      }}
    </p>
    <div class="stack tight" [id]="textId()">
      @if (number() !== null) {
        <!-- Focusable: where the focus goes when the question before it is deleted. -->
        @let title = texts()[0] ?? ('editor.question' | translate: { number: number() });
        <h2 class="verbatim" tabindex="-1">{{ title }}</h2>
      }
      @for (text of texts().slice(number() === null ? 0 : 1); track $index) {
        <p class="verbatim">{{ text }}</p>
      }
      @for (file of files(); track $index) {
        <div class="media"><app-media-preview [file]="file" preload="none" /></div>
      }
      @if (partMissing()) {
        <p>{{ 'editor.partMissing' | translate }}</p>
      }
    </div>
    @if (none(); as key) {
      <p class="soft">{{ key | translate }}</p>
    }
    <ul>
      @for (answer of answers(); track answer.id; let i = $index) {
        <li [class.right]="answer.correct">
          @if (marked()) {
            <app-answer-mark [index]="i" />
          }
          @if (answer.partner !== undefined) {
            <span class="verbatim">{{ answer.text }}</span>
            <app-icon name="next" />
            &ngsp;<span class="visually-hidden">{{ 'editor.pairs.goesWith' | translate }}</span
            >&ngsp;
            <span class="verbatim">{{ answer.partner }}</span>
          } @else if (answer.fixed) {
            @let key = 'questionType.' + type!.id + '.options.' + answer.id;
            <span>{{ key | translate | orStored: key : answer.text }}</span>
          } @else if (answer.file) {
            <span class="picture"><app-media-preview [file]="answer.file" preload="none" /></span>
          } @else {
            <span class="verbatim">{{ answer.text }}</span>
          }
          @if (answer.correct) {
            &ngsp;<span class="tag"
              ><app-icon name="check" />{{ 'editor.correct' | translate }}</span
            >
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-width: 0;
    }
    .media {
      height: 9rem;
    }
    .picture {
      height: 4rem;
    }
    ul {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(15rem, 100%), 1fr));
      gap: var(--space-2);
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-2);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
    }
    li > span:not(.tag) {
      flex: 1 1 3rem;
      min-width: 0;
    }
    li.right {
      border: 2px solid var(--color-correct);
      background: var(--color-correct-wash);
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      margin-inline-start: auto;
      color: var(--color-correct);
      font-size: var(--text-small);
      font-weight: var(--font-weight-strong);
    }
  `,
})
export class QuestionSummary {
  readonly question = input.required<Question>();
  /** What the question gets if it follows the quiz. */
  readonly quizTiming = input.required<Timing>();
  /** Undefined while the types are not fetched, null for one the server does not list. */
  readonly definition = input<QuestionType | null>();
  /** The question's place in the quiz, from 1; null for one that is not listed, without heading. */
  readonly number = input<number | null>(null);
  readonly textId = input<string>();

  private readonly language = inject(TranslateService).currentLang;
  protected readonly points = computed(() => ({
    points: this.question().maxPoints.toLocaleString(this.language() ?? 'en'),
  }));

  protected readonly partMissing = computed(() => {
    if (this.question().design) {
      return false;
    }
    const definition = this.definition();
    if (definition) {
      return !canEditQuestion(definition, this.question());
    }
    return definition === null || this.texts().length < this.question().content.length;
  });

  /** The blocks of a design: those that are answers, and the others. */
  private readonly parts = computed(() => {
    const design = this.question().design;
    if (!design) {
      return null;
    }
    const all = design.rows.flat().flatMap((area) => area.blocks as SummaryBlock[]);
    const click = design.asks.find((ask) => ask.do === 'click');
    // What is answered on a map or typed is not a list of blocks.
    const answered = new Set(design.asks.flatMap((ask) => ask.blocks));
    // Where things are dragged to, which is told with what belongs there.
    for (const id of design.asks.flatMap((ask) => ask.to ?? [])) {
      const area = design.rows.flat().find((area) => area.id === id);
      for (const block of area?.blocks ?? [{ id }]) {
        answered.add(block.id);
      }
    }
    return {
      shown: all.filter((block) => !answered.has(block.id)),
      chosen: all.filter((block) => click?.blocks.includes(block.id)),
      right: (click?.right ?? []) as string[],
      // Asked on a map or in a field, each with its block.
      others: design.asks
        .filter((ask) => ask.do !== 'click')
        .map((ask) => ({ ask, block: all.find((block) => block.id === ask.blocks[0])! })),
    };
  });

  private readonly maps = inject(MapData);
  private readonly sets = inject(Sets);
  private readonly translate = inject(TranslateService);
  /** A country, region or place has only an id in the question: its name is in the map's files. */
  private readonly arrived = signal(0);

  constructor() {
    effect(() => {
      for (const { ask, block } of this.parts()?.others ?? []) {
        const right = ask.right as (Target & TypedRight) | undefined;
        const loaded = () => this.arrived.update((count) => count + 1);
        if (ask.do === 'pin' && right && 'area' in right) {
          void this.maps.load(countryOf(right.area) ?? undefined).then(loaded, () => undefined);
        } else if (ask.do === 'type' && right?.items && typeof block.list === 'string') {
          void this.maps.items([block.list]).then(loaded, () => undefined);
        } else if (ask.do === 'name' && block.set) {
          void this.sets.load(block.set).catch(() => undefined);
        }
      }
    });
  }

  protected readonly texts = computed(() => {
    const parts = this.parts();
    if (parts) {
      return parts.shown.flatMap((block) => block.text ?? []);
    }
    const { content } = this.question();
    const definition = this.definition();
    // Without the type, a stored text is still shown, so that the question can be told apart.
    if (!definition) {
      return content.flatMap((value) => plainText(value) ?? []);
    }
    return definition.content.flatMap(({ block }, i) => {
      const editor = contentBlock(block);
      return editor && !editor.file ? [editor.describe(editor.read(content[i]))] : [];
    });
  });

  protected readonly files = computed(() => {
    const parts = this.parts();
    if (parts) {
      return parts.shown.flatMap((block) => block.file ?? []);
    }
    const { content } = this.question();
    return (this.definition()?.content ?? []).flatMap(({ block }, i) => {
      const editor = contentBlock(block);
      return editor?.file?.(editor.read(content[i])) ?? [];
    });
  });

  private readonly inputBlock = computed(() => {
    const definition = this.definition();
    return definition ? inputBlock(definition) : undefined;
  });
  protected readonly marked = computed(
    () => !this.parts()?.others.length && (this.inputBlock()?.marks ?? true),
  );
  protected readonly none = computed(() =>
    this.answers().length ? undefined : this.inputBlock()?.none,
  );

  protected readonly answers = computed(
    (): {
      id: string;
      text: string;
      file?: string;
      correct: boolean;
      fixed?: boolean;
      partner?: string;
    }[] => {
      const parts = this.parts();
      if (parts) {
        return [
          ...parts.others.map(({ ask, block }) => ({
            id: ask.id,
            text: this.said(ask, block),
            correct: true,
          })),
          ...parts.chosen.map(({ id, text, file }) => ({
            id,
            text: text ?? '',
            file,
            correct: parts.right.includes(id),
          })),
        ];
      }
      const definition = this.definition();
      const block = definition && inputBlock(definition);
      if (!definition || !block) {
        return [];
      }
      const { input, scoring } = this.question();
      // Values of another scoring block say nothing about what is correct.
      const known = block.scoring === definition.scoring.block ? scoring : null;
      return block.describe(definition, block.read(definition, input, known));
    },
  );

  /** In words, what is right on a map or in a field. */
  private said(ask: Ask, block: SummaryBlock): string {
    this.language();
    this.arrived();
    if (ask.do === 'name') {
      return this.translate.instant('editor.toName', {
        count: this.sets.expand(block as MapSettings).length,
      });
    }
    if (ask.do === 'drag') {
      const areas = this.question().design!.rows.flat();
      const name = (id: string) =>
        (areas.find((area) => area.id === id)?.blocks ?? areas.flatMap((area) => area.blocks))
          .filter((each) => each.id === id || areas.some((area) => area.id === id))
          .map((each) => each.text ?? this.translate.instant('media.imageAlt'))
          .join(' ');
      return Object.entries((ask.right ?? {}) as Record<string, string>)
        .map(([thing, to]) => `${name(thing)} → ${name(to)}`)
        .join(', ');
    }
    if (ask.do === 'pin') {
      const target = ask.right as Target;
      if (!('area' in target)) {
        return target.name ?? '';
      }
      const shape = this.maps.shape(target.area);
      return shape ? this.maps.name(shape) : this.translate.instant('editor.pinArea');
    }
    const right = (ask.right ?? {}) as TypedRight;
    if (right.value !== undefined) {
      return [right.value.toLocaleString(this.language() ?? 'en'), block.unit].join(' ').trim();
    }
    const items = right.items?.map((id) =>
      Array.isArray(block.list) ? id : this.maps.nameOf(id) || id,
    );
    return (items ?? right.texts ?? []).join(', ');
  }
}
