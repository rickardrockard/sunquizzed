import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Ask, DesignBlock, TypedRight } from '../../game/design/design';
import { Target } from '../../map/map';
import { mediaKind } from '../../game/media/media';
import { titleOf } from '../../map/suggest';
import { Timing } from '../../game/game-state';
import { measured } from '../../scale/ruler';
import { MapData, countryOf } from '../../map/map-data';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { MediaPreview } from '../media/media-preview';
import { Question, isPage } from '../quiz-api';
import { Flags } from '../studio/flags';
import { MapSet, MapSettings } from '../studio/model';
import { Sets } from '../studio/sets';
import { Group, askParts, groupsOf, mostPoints, ownPoints } from '../../game/design/parts';

type SummaryBlock = DesignBlock & { set?: MapSet };
interface Listed {
  id: string;
  text: string;
  file?: string;
  correct: boolean;
  /** A pair, or a thing and where it is sorted: its two sides, instead of `text` and `file`. */
  pair?: DesignBlock[][];
}
interface List {
  id: string;
  group?: Group;
  /** Its name is the question's heading. */
  titled?: boolean;
  answers: Listed[];
}

/** A question as it is stored, with the correct answers named in words. */
@Component({
  selector: 'app-question-summary',
  imports: [AnswerMark, Icon, MediaPreview, NgTemplateOutlet, TranslatePipe],
  template: `
    @if (!page()) {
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
    } @else if (listed() && texts().length) {
      <!-- What tells a page from a question. Without a text the heading says it. -->
      <p class="soft small">{{ 'editor.page' | translate }}</p>
    }
    <div class="stack tight" [id]="textId()">
      @if (listed()) {
        <!-- Focusable: where the focus goes when the entry before it is deleted. -->
        @let fallback =
          page()
            ? ('editor.page' | translate)
            : ('editor.question' | translate: { number: number() });
        <h2 class="verbatim" tabindex="-1">{{ texts()[0] ?? fallback }}</h2>
      }
      @for (text of texts().slice(listed() ? 1 : 0); track $index) {
        <p class="verbatim">{{ text }}</p>
      }
      @for (ends of wordEnds(); track $index) {
        <p class="soft small verbatim">{{ ends }}</p>
      }
      @if (page() && mapped()) {
        <p class="soft">{{ 'editor.pageMap' | translate }}</p>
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
      @if (name && !list.titled) {
        <p class="group verbatim" aria-hidden="true">{{ name }}</p>
      }
      @if (list.answers.length) {
        <ul [attr.aria-label]="name" [class.pairs]="list.answers[0]?.pair">
          @for (answer of list.answers; track answer.id; let i = $index) {
            <li [class.right]="answer.correct">
              @if (marked()) {
                <app-answer-mark [index]="i" />
              }
              @if (answer.file) {
                <span class="picture"
                  ><app-media-preview [file]="answer.file" preload="none"
                /></span>
              }
              @if (answer.pair; as pair) {
                <span class="pair">
                  <ng-container *ngTemplateOutlet="side; context: { $implicit: pair[0] }" />
                  <span>&ngsp;→&ngsp;</span>
                  <ng-container *ngTemplateOutlet="side; context: { $implicit: pair[1] }" />
                </span>
              } @else if (answer.text || !answer.file) {
                <!-- Beside a picture on a scale: its value, or its place in the order. -->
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
    }

    <ng-template #side let-blocks>
      <span class="side">
        @for (block of blocks; track block.id) {
          @switch (kind(block)) {
            @case ('sound') {
              <span>{{ 'editor.pair.sound' | translate }}</span>
            }
            @case ('video') {
              <span>{{ 'editor.pair.video' | translate }}</span>
            }
            @case (null) {
              <span class="verbatim">{{ block.text }}</span>
            }
            @default {
              <span class="thumb"><app-media-preview [file]="block.file" /></span>
              <!-- Its room is there before the names have come. -->
              @if (kind(block) === 'flag') {
                <span class="country">&ngsp;{{ countries().get(block.file) }}</span>
              }
            }
          }
        }
      </span>
    </ng-template>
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
    /* Wider, for two things side by side. */
    ul.pairs {
      grid-template-columns: repeat(auto-fill, minmax(min(20rem, 100%), 1fr));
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
    li > span.pair {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: var(--space-2);
      /* The whole width, with "Correct" below: so that names are not broken. */
      flex-basis: 100%;
    }
    .side {
      display: flex;
      flex-direction: column;
      align-items: center;
      min-width: 0;
      hyphens: auto;
      overflow-wrap: anywhere;
      text-align: center;
    }
    .thumb {
      width: 4.5rem;
      max-width: 100%;
      height: 3rem;
      overflow-y: auto;
    }
    .country {
      min-height: 1lh;
      font-size: var(--text-small);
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
  /** The question's number among the questions, from 1; null for an info page. */
  readonly number = input<number | null>(null);
  /** In the quiz's list, where it has a heading of its own. */
  readonly listed = input(false);
  readonly textId = input<string>();

  private readonly language = inject(TranslateService).currentLang;
  protected readonly page = computed(() => isPage(this.question()));
  protected readonly mapped = computed(() =>
    this.question()
      .design.rows.flat()
      .some((area) => area.blocks.some((block) => block.block === 'map')),
  );
  /** With points of their own, the most that all of it gives. */
  protected readonly most = computed(() => {
    const { design, maxPoints } = this.question();
    this.arrived();
    return ownPoints(design)
      ? mostPoints(design, maxPoints ?? 0, (ask) => {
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
    points: (this.most() ?? this.question().maxPoints ?? 0).toLocaleString(this.language() ?? 'en'),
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
  private readonly flags = inject(Flags);
  private readonly sets = inject(Sets);
  private readonly translate = inject(TranslateService);
  /** A country, region or place has only an id in the question: its name is in the map's files. */
  private readonly arrived = signal(0);

  /**
   * The flags, asked for only where a pair shows one: a question holds the flag's file alone. Where
   * they cannot be had, as for an administrator, a flag is shown without its country.
   */
  private readonly flagList = resource({
    params: () => {
      const paired = this.answers().flatMap((answer) => answer.pair?.flat() ?? []);
      return paired.some((block) => this.kind(block) === 'flag')
        ? (this.language() ?? 'en')
        : undefined;
    },
    loader: () => this.flags.load(),
  });
  /** The countries' names by their flags' files. */
  protected readonly countries = computed(() => {
    const names = new Map<string, string>();
    if (this.flagList.hasValue()) {
      const { flags, items } = this.flagList.value();
      for (const { country, file } of flags.values()) {
        names.set(file, titleOf(items, country) ?? '');
      }
    }
    return names;
  });

  protected kind(block: DesignBlock) {
    return block.file ? mediaKind(block.file) : null;
  }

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
  private readonly groups = computed(() => groupsOf(this.question().design));

  /** The answers as they are listed: together, or with several groups of choices by group. */
  protected readonly lists = computed((): List[] => {
    const all = this.answers();
    const groups = this.groups();
    if (!groups.size) {
      return [{ id: '', answers: all }];
    }
    const title = this.parts().shown.find((block) => block.text)?.id;
    const { clicks } = this.parts();
    const grouped = clicks.map((ask) => {
      const group = groups.get(ask.id)!;
      return {
        id: ask.id,
        group,
        titled: group.textId === title,
        answers: all.filter((answer) => ask.blocks.includes(answer.id)),
      };
    });
    const rest = all.filter((answer) => !clicks.some((ask) => ask.blocks.includes(answer.id)));
    return rest.length ? [{ id: '', answers: rest }, ...grouped] : grouped;
  });

  protected readonly texts = computed(() => {
    // A text that names a group stands at its group; the first is the question's heading.
    const names = new Set([...this.groups().values()].map(({ textId }) => textId));
    return this.parts()
      .shown.filter((block) => block.text)
      .filter((block, i) => !i || !names.has(block.id))
      .map((block) => block.text!);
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
          : ask.do === 'drag'
            ? this.paired(ask)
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

  /** Each thing that is dragged, with the block or the area it belongs to. */
  private paired(ask: Ask): Listed[] {
    const areas = this.question().design.rows.flat();
    const blocks = areas.flatMap((area) => area.blocks);
    const side = (id: string) =>
      areas.find((area) => area.id === id)?.blocks ?? blocks.filter((block) => block.id === id);
    return Object.entries((ask.right ?? {}) as Record<string, string>).map(([thing, to]) => ({
      id: thing,
      text: '',
      correct: true,
      pair: [side(thing), side(to)],
    }));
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
