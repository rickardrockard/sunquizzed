import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Ask, DesignBlock, TypedRight } from '../../game/design/design';
import { Target } from '../../map/map';
import { Timing } from '../../game/game-state';
import { measured } from '../../scale/ruler';
import { MapData, countryOf } from '../../map/map-data';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { MediaPreview } from '../media/media-preview';
import { Question } from '../quiz-api';
import { MapSet, MapSettings, fromDesign, groupName, groups, written } from '../studio/model';
import { Sets } from '../studio/sets';
import { askParts, mostPoints, ownPoints } from '../../game/design/parts';

type SummaryBlock = DesignBlock & { set?: MapSet };
interface Listed {
  id: string;
  text: string;
  file?: string;
  correct: boolean;
}

/** A question as it is stored, with the correct answers named in words. */
@Component({
  selector: 'app-question-summary',
  imports: [AnswerMark, Icon, MediaPreview, TranslatePipe],
  template: `
    <p class="soft small">
      @if (number() !== null) {
        {{ 'editor.question' | translate: { number: number() } }} ·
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
        (most() !== null
          ? 'studio.points.most'
          : question().maxPoints === 1
            ? 'editor.pointOne'
            : 'editor.pointsOf'
        ) | translate: points()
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
      @for (ends of wordEnds(); track $index) {
        <p class="soft small verbatim">{{ ends }}</p>
      }
      @for (file of files(); track $index) {
        <div class="media"><app-media-preview [file]="file" preload="none" /></div>
      }
    </div>
    <!-- With several groups of choices each is a list of its own, with its letters from A. -->
    @for (list of lists(); track list.id) {
      @let name =
        list.group ? (list.group.name ?? ('studio.group.choice' | translate: list.group)) : null;
      <!-- The first text is said above already. -->
      @if (name && list.group!.name !== written(texts()[0])) {
        <p class="group verbatim" aria-hidden="true">{{ name }}</p>
      }
      <ul [attr.aria-label]="name">
        @for (answer of list.answers; track answer.id; let i = $index) {
          <li [class.right]="answer.correct">
            @if (marked()) {
              <app-answer-mark [index]="i" />
            }
            @if (answer.file) {
              <span class="picture"><app-media-preview [file]="answer.file" preload="none" /></span>
            }
            <!-- Beside a picture on a scale: its value, or its place in the order. -->
            @if (answer.text || !answer.file) {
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
    }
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
    .group {
      font-weight: var(--font-weight-strong);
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
  /** The question's place in the quiz, from 1; null for one that is not listed, without heading. */
  readonly number = input<number | null>(null);
  readonly textId = input<string>();

  protected readonly written = written;
  private readonly language = inject(TranslateService).currentLang;
  /** With points of their own, the most that all of it gives. */
  protected readonly most = computed(() => {
    const { design, maxPoints } = this.question();
    this.arrived();
    return ownPoints(design)
      ? mostPoints(design, maxPoints, (ask) => {
          const map = design.rows
            .flat()
            .flatMap((area) => area.blocks)
            .find((block) => block.id === ask.blocks[0]);
          return ask.do === 'name'
            ? this.sets.expand(map as MapSettings).length
            : askParts(design, ask);
        })
      : null;
  });
  protected readonly points = computed(() => ({
    points: (this.most() ?? this.question().maxPoints).toLocaleString(this.language() ?? 'en'),
  }));

  /** The blocks of a design: those that are answers, and the others. */
  private readonly parts = computed(() => {
    const { design } = this.question();
    const all = design.rows.flat().flatMap((area) => area.blocks as SummaryBlock[]);
    const clicks = design.asks.filter((ask) => ask.do === 'click');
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
      chosen: all.filter((block) => clicks.some((ask) => ask.blocks.includes(block.id))),
      clicks,
      right: clicks.flatMap((ask) => (ask.right ?? []) as string[]),
      // Asked on a map, a scale or in a field, each with its block.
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
      for (const { ask, block } of this.parts().others) {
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

  /** With several groups of choices, what each is called on the screens, by its ask. */
  private readonly groupNames = computed(() => {
    const { clicks } = this.parts();
    if (clicks.length < 2) {
      return [];
    }
    const model = fromDesign(this.question().design);
    const found = groups(model);
    return clicks.map((ask, i) => {
      const group = found.find((other) => other.id === ask.id);
      const name = group ? groupName(model, group) : null;
      return { ask, name, number: i + 1 };
    });
  });

  /** The answers as they are listed: together, or with several groups of choices by group. */
  protected readonly lists = computed(
    (): { id: string; group?: { name: string | null; number: number }; answers: Listed[] }[] => {
      const all = this.answers();
      const named = this.groupNames();
      if (!named.length) {
        return [{ id: '', answers: all }];
      }
      const grouped = named.map(({ ask, name, number }) => ({
        id: ask.id,
        group: { name, number },
        answers: all.filter((answer) => ask.blocks.includes(answer.id)),
      }));
      const rest = all.filter((answer) => !named.some(({ ask }) => ask.blocks.includes(answer.id)));
      return rest.length ? [{ id: '', answers: rest }, ...grouped] : grouped;
    },
  );

  protected readonly texts = computed(() => {
    // A text that names a group stands at its group; the first is the question's heading.
    const names = new Set(this.groupNames().map(({ name }) => name));
    return this.parts()
      .shown.flatMap((block) => block.text ?? [])
      .filter((text, i) => !i || !names.has(written(text)));
  });

  protected readonly files = computed(() =>
    this.parts().shown.flatMap((block) => block.file ?? []),
  );

  /** A scale between words says which end its order starts at. */
  protected readonly wordEnds = computed(() =>
    this.question()
      .design.rows.flat()
      .flatMap((area) => area.blocks)
      .flatMap(({ low, high }) => (low === undefined ? [] : [`${low} → ${high}`])),
  );

  /** A place or a field has no marks of its own, as choices have. */
  protected readonly marked = computed(() => !this.parts().others.length);

  protected readonly answers = computed((): Listed[] => {
    const { others, chosen, right } = this.parts();
    return [
      ...others.flatMap(({ ask, block }) =>
        ask.do === 'place'
          ? this.placed(ask)
          : [{ id: ask.id, text: this.said(ask, block), correct: true }],
      ),
      ...chosen.map(({ id, text, file }) => ({
        id,
        text: text ?? '',
        file,
        correct: right.includes(id),
      })),
    ];
  });

  /**
   * Each thing of a scale with where it belongs: its value, or for words its place in the order,
   * which is also the order of the list when only the order counts.
   */
  private placed(ask: Ask) {
    const language = this.language() ?? 'en';
    const all = this.question()
      .design.rows.flat()
      .flatMap((area) => area.blocks);
    const scale = all.find((block) => block.id === ask.on)!;
    const values = (ask.right as { values: Record<string, number> }).values;
    const things = ask.blocks.map((id) => all.find((block) => block.id === id)!);
    if (ask.rule === 'order') {
      things.sort((a, b) => values[a.id] - values[b.id]);
    }
    return things.map(({ id, text, file }) => {
      const value = values[id];
      const said =
        scale.low === undefined
          ? [text, measured(value, language, scale)].filter(Boolean).join(': ')
          : [`${value}.`, text].filter(Boolean).join(' ');
      return { id, text: said, file, correct: true };
    });
  }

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
      const areas = this.question().design.rows.flat();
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
