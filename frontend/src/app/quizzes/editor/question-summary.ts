import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Target } from '../../map/map';
import { Timing } from '../../game/game-state';
import { MapData, countryOf } from '../../map/map-data';
import type { Shape } from '../../map/shapes';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { OrStored } from '../blocks/or-stored';
import { MediaPreview } from '../media/media-preview';
import { canEditQuestion, contentBlock, inputBlock, plainText } from '../blocks/registry';
import { Question, QuestionType } from '../quiz-api';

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
    const ask = design.asks[0];
    const all = design.rows.flat().flatMap((area) => area.blocks);
    // With a pin the answer is a place on the map, not a list of blocks.
    const picked = ask.do === 'click';
    return {
      shown: all.filter((block) => !ask.blocks.includes(block.id)),
      chosen: picked ? all.filter((block) => ask.blocks.includes(block.id)) : [],
      right: picked ? ((ask.right ?? []) as string[]) : [],
    };
  });

  /** What is right for a pin. */
  private readonly target = computed(() => {
    const ask = this.question().design?.asks[0];
    return ask?.do === 'pin' ? (ask.right as Target | undefined) : undefined;
  });

  private readonly maps = inject(MapData);
  private readonly translate = inject(TranslateService);
  /** A country or region has only an id in the question: its name is in the map's files. */
  private readonly area = signal<Shape | undefined>(undefined);

  constructor() {
    effect(() => {
      const target = this.target();
      if (target && 'area' in target) {
        void this.maps.load(countryOf(target.area) ?? undefined).then(
          () => this.area.set(this.maps.shape(target.area)),
          () => undefined,
        );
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
  protected readonly marked = computed(() => !this.target() && (this.inputBlock()?.marks ?? true));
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
      const target = this.target();
      if (target) {
        return [{ id: 'pin', text: this.nameOf(target), correct: true }];
      }
      if (parts) {
        return parts.chosen.map(({ id, text, file }) => ({
          id,
          text: text ?? '',
          file,
          correct: parts.right.includes(id),
        }));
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

  private nameOf(target: Target): string {
    this.language();
    if (!('area' in target)) {
      return target.name ?? '';
    }
    const shape = this.area();
    return shape ? this.maps.name(shape) : this.translate.instant('editor.pinArea');
  }
}
