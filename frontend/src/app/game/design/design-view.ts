import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Pin, Target, markId } from '../../map/map';
import { MapData } from '../../map/map-data';
import { MapView } from '../../map/map-view';
import { ListItem } from '../../map/suggest';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { countryName } from '../media/country-name';
import { isFlag, mediaKind } from '../media/media';
import { MediaImage } from '../media/media-image';
import type { Places } from '../../scale/scale';
import { ScaleBoard } from '../../scale/scale-board';
import { ScaleLine } from '../../scale/scale-line';
import { DragBoard, Placing } from '../../drag/drag-board';
import { SETTLE } from '../settle';
import {
  AnswerValue,
  Area,
  Ask,
  Design,
  DesignAnswer,
  DesignBlock,
  DesignCounts,
  DesignGiven,
  DesignSolution,
  FixedParts,
  fixedOf,
  JudgedParts,
  Scored,
  TypedRight,
} from './design';
import { DesignButton } from './button';
import { DesignClip } from './clip';
import { DesignField } from './field';
import { sheet } from './keyboard';
import { DesignNamer } from './namer';
import { DesignSoon } from './soon';
import { listsOf, looksOf, nextMark } from './naming';
import { apart, blocksOf, groupsOf, marksOf, partsOf, worthOfPart } from './parts';
import { ACTS, BLOCKS } from './registry';
import { useDesignTexts } from './texts';
import { Turn, turnsOf } from './turns';

/** Which size of text: by the length of the longest, up to the first of these, the second, or more. */
const size = (short: number, medium: number, length: number) =>
  length <= short ? 0 : length <= medium ? 1 : 2;

/**
 * Where each block of an area stands when clues take turns: those of each step stand in the same
 * lines as those of the others, from where the first of them is. Null where none do.
 */
function linesOf(turns: (Turn | undefined)[]): number[] | null {
  const first = turns.findIndex((turn) => turn);
  if (first < 0) {
    return null;
  }
  const count = new Map<number, number>();
  const within = turns.map((turn) => {
    if (!turn) {
      return 0;
    }
    count.set(turn.at, (count.get(turn.at) ?? 0) + 1);
    return count.get(turn.at)!;
  });
  const shared = Math.max(...count.values());
  let after = first + shared;
  return turns.map((turn, i) => (turn ? first + within[i] : i < first ? i + 1 : ++after));
}

const full = (block: DesignBlock) => {
  const kind = BLOCKS[block.block];
  return !!(
    block.hidden ||
    kind === 'field' ||
    kind === 'scale' ||
    (kind === 'map'
      ? block.view
      : kind === 'picture'
        ? block.file || block.kind
        : block.text?.trim())
  );
};

/**
 * On the big screen, where pictures are answered with, two or more pictures to look at in one area
 * stand abreast: above each other they took the room of the answers, which shrank to slivers. Each
 * gets the width of an answer, also a clue that is to come, whose room is so there from the start.
 */
function abreast<
  Item extends { block: DesignBlock; ask?: Ask; kind: string | null; line: number | null },
  Shape extends { items: Item[]; asked: boolean; tracks: string | null; shape: string },
>(area: Shape, answers: number) {
  const looked = (item: Item) =>
    !item.ask && (item.kind === 'picture' || item.kind === 'soon') && isPicture(item.block);
  const count = area.items.filter(looked).length;
  // Clues that take turns already share their room.
  if (!answers || area.asked || area.tracks || count < 2) {
    return { ...area, abreast: false, across: null };
  }
  // Two tracks to a picture, so that the pictures can stand in the middle.
  const columns = Math.max(answers, count);
  let column = columns - count + 1;
  let line = 0;
  let shared = 0;
  const tracks: string[] = [];
  const items = area.items.map((item) => {
    const side = looked(item);
    if (!side || !shared) {
      line = tracks.push(
        side
          ? 'minmax(4em, 1fr)'
          : ['picture', 'video', 'map'].includes(item.kind ?? '')
            ? 'minmax(0, 1fr)'
            : 'auto',
      );
      shared ||= side ? line : 0;
    }
    if (!side) {
      return { ...item, line, column: null };
    }
    const at = `${column} / span 2`;
    column += 2;
    return { ...item, line: shared, column: at };
  });
  return {
    ...area,
    items,
    abreast: true,
    tracks: tracks.join(' '),
    across: `repeat(${2 * columns}, minmax(0, 1fr))`,
    shape: `${area.shape} d-abreast`,
  };
}

/** Whether a `media` block is a picture or a flag, also one that is hidden. */
const isPicture = (block: DesignBlock) => block.block === 'media' && !clipOf(block);

/** Whether a `media` block is a sound or video, also one whose file the server leaves out. */
const clipOf = ({ block, kind, file }: DesignBlock) => {
  const found = block === 'media' ? (kind ?? mediaKind(file ?? '')) : null;
  return found === 'sound' || found === 'video' ? found : null;
};

/**
 * What is not to be broken: a run without spaces or hyphens. Chinese, Japanese, Thai, Lao, Khmer
 * and Burmese are written without spaces and may break between any letters, so they are left out.
 */
const WORDS =
  /[^\s\-\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}\uFF00-\uFF60]+/gu;

/**
 * Whether a word stands on two lines; a hyphen is a place to break. The widths, which are whole
 * pixels, miss a word that lacks less than one.
 */
function broken(element: Element): boolean {
  const range = document.createRange();
  return [...element.childNodes].some(
    (node) =>
      node.nodeType === Node.TEXT_NODE &&
      [...node.textContent!.matchAll(WORDS)].some((word) => {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        // Where there is no layout, there are no boxes.
        const tops = [...(range.getClientRects?.() ?? [])].map((box) => Math.round(box.top));
        return new Set(tops).size > 1;
      }),
  );
}

// Comes with this view, so that nothing has to be fetched when there is something to keep.
export { Drafts } from './drafts';

/**
 * A question's design, on the host's screen, a player's phone and as the studio's preview. It takes
 * its size from its box. The page around it has the button that sends the answer, and this view says
 * what it says.
 */
@Component({
  selector: 'app-design-view',
  imports: [
    AnswerMark,
    DesignClip,
    DesignField,
    DesignNamer,
    DesignSoon,
    DragBoard,
    Icon,
    MapView,
    MediaImage,
    ScaleBoard,
    ScaleLine,
    TranslatePipe,
  ],
  template: `
    @let big = screen() === 'stage';
    <!-- A design that asks nothing is an info page. -->
    <div
      #view
      class="d"
      [class.ds]="big"
      [class.dp]="!big"
      [class.d-groups]="grouped()"
      [class.d-page]="!design().asks.length"
    >
      @for (row of rows(); track $index) {
        <!-- Things and their places, wherever they stand in the design. -->
        @if (row.board; as board) {
          <div class="dr d-answers d-drag" [style.flex-grow]="row.grow">
            <app-drag-board
              [kind]="board.kind"
              [things]="board.things"
              [goals]="board.goals"
              [screen]="screen()"
              [value]="board.value"
              [locked]="board.locked"
              [solution]="board.solution"
              [shares]="board.shares"
              [fixed]="board.fixed"
              [judged]="board.judged"
              [maxPoints]="board.worth"
              [minus]="design().minus ?? {}"
              [counts]="counts()?.[board.ask.id]"
              [total]="total()"
              (changed)="drag(board.ask, $event)"
            />
          </div>
        } @else {
          <div
            class="dr"
            [class.d-answers]="row.lines"
            [class.d-pictured]="row.pictured"
            [style.flex-grow]="row.grow"
          >
            @for (area of row.areas; track area.id) {
              <div
                [class]="area.shape"
                [class.d-turning]="area.tracks && !area.abreast"
                [style.grid-template-rows]="area.tracks"
                [style.grid-template-columns]="area.across"
                [style.max-height.em]="big && !row.pictured && area.asked ? area.lines * 5.5 : null"
                [attr.role]="area.group ? 'group' : null"
                [attr.aria-label]="
                  area.group &&
                  (area.group.name ?? ('worth.group' | translate) + ' ' + area.group.number)
                "
              >
                @for (item of area.items; track item.block.id) {
                  @let block = item.block;
                  <div
                    class="di"
                    [class.d-off]="item.off"
                    [style.grid-row]="item.line"
                    [style.grid-column]="item.column"
                    [class.d-side]="item.column"
                    [class.dc]="item.ask"
                    [class.d-map]="item.kind === 'map'"
                    [class.d-scale]="item.kind === 'scale'"
                    [class.d-video]="item.kind === 'video'"
                    [class.d-shot]="item.kind === 'picture' && !item.ask"
                    [class.d-name]="item.names"
                    [class.d-listed]="item.map?.naming && solution()"
                    [class.d-ghost]="item.empty"
                    [class.d-flag]="item.ask && item.flag"
                    [class.d-hidden]="block.hidden && item.kind !== 'soon'"
                    [class.d-clue]="block.step"
                    [class.d-clue-picture]="
                      block.step && block.block === 'media' && (!block.kind || item.flag)
                    "
                    [class.d-chosen]="item.chosen"
                    [class.d-right]="item.right"
                    [class.d-other]="item.right === false"
                  >
                    @if (item.ask && !big && !solution()) {
                      <button
                        type="button"
                        class="d-press"
                        [attr.aria-pressed]="item.chosen"
                        [attr.aria-disabled]="locked() || block.hidden || item.empty || item.fixed"
                        (click)="press(item.ask, block)"
                      >
                        <app-answer-mark [index]="item.letter" />&ngsp;
                        @if (item.kind === 'words') {
                          <span class="d-words">{{ block.text }}</span>
                        } @else {
                          <span class="visually-hidden">{{
                            (item.flag ? 'media.flag' : 'media.imageAlt') | translate
                          }}</span>
                        }
                      </button>
                    } @else if (item.ask) {
                      <app-answer-mark [index]="item.letter" />&ngsp;
                      @if (item.kind === 'words') {
                        <span class="d-words">{{ block.text }}</span>
                      }
                    } @else if (item.kind === 'words') {
                      <p class="d-words">{{ block.text }}</p>
                    }
                    @if (item.kind === 'picture') {
                      <div class="d-picture">
                        @if (block.file) {
                          <app-media-image
                            [file]="block.file"
                            [width]="block.width"
                            [height]="block.height"
                            [boxed]="!!item.ask"
                            [country]="block.country"
                            [silent]="!!item.ask && !big && !solution()"
                          />
                        } @else {
                          @let ratio = (block.width ?? 4) / (block.height ?? 3);
                          <span
                            class="d-space"
                            [style.aspect-ratio]="ratio"
                            [style.width]="'min(100%, var(--media-height) * ' + ratio + ')'"
                          ></span>
                        }
                      </div>
                      <!--
                        The name of the flag's country, once closed. A screen reader has it from
                        the picture's text.
                      -->
                      @if (item.flag) {
                        <span class="d-country" aria-hidden="true">
                          <span>{{ item.country }}</span>
                        </span>
                      }
                    } @else if (item.kind === 'sound' || item.kind === 'video') {
                      @if (big && playback() === 'players') {
                        <p class="soft d-elsewhere">
                          {{
                            (item.kind === 'video' ? 'media.onPhonesVideo' : 'media.onPhonesSound')
                              | translate
                          }}
                        </p>
                      } @else if (block.file) {
                        <app-design-clip
                          [file]="block.file"
                          [video]="item.kind === 'video'"
                          [parts]="block.parts"
                          [from]="block.step ?? 1"
                          [step]="step()"
                          [autoplay]="autoplay() && block.id === starts()"
                          [prominent]="big || playback() === 'players'"
                        />
                      } @else {
                        <p class="soft d-elsewhere">{{ 'clip.onStage' | translate }}</p>
                      }
                    } @else if (item.map; as map) {
                      <div class="d-inner">
                        <app-map
                          [map]="map.block"
                          [use]="map.use"
                          [pin]="map.pin"
                          [right]="map.right"
                          [others]="map.others"
                          [looks]="map.looks"
                          [focus]="map.focus"
                          (pressed)="place(map.ask!, $event)"
                          (picked)="select(map.ask!, $event)"
                        />
                        @if (map.done) {
                          <p class="d-done">
                            <app-icon name="check" />{{ 'parts.already' | translate }}
                          </p>
                        }
                        @if (map.naming; as ask) {
                          <app-design-namer
                            [askId]="ask.id"
                            [screen]="screen()"
                            [marks]="map.block.marks ?? []"
                            [named]="named(ask)"
                            [items]="lists()[ask.id] ?? null"
                            [failed]="!!failed()[ask.id]"
                            (retry)="again()"
                            [chosen]="map.focus"
                            [locked]="locked() || sent()"
                            [closed]="!!solution()"
                            [counts]="counts()?.[ask.id]"
                            [total]="total()"
                            [nameOf]="nameOf()"
                            [fixed]="map.fixedMarks"
                            [instant]="instant()"
                            [shares]="map.shares"
                            [told]="map.told"
                            (take)="take(ask, $event)"
                            (next)="next(ask)"
                            (back)="back()"
                          />
                        }
                      </div>
                    } @else if (item.kind === 'soon') {
                      <app-design-soon [step]="block.step!" />
                    } @else if (item.field; as field) {
                      <app-design-field
                        [block]="block"
                        [screen]="screen()"
                        [value]="field.value"
                        [items]="field.items"
                        [failed]="!!failed()[field.ask.id]"
                        (retry)="again()"
                        [locked]="locked() || sent() || field.held"
                        [right]="field.right"
                        [pending]="pending()"
                        [given]="field.given"
                        [number]="field.number"
                        [fixed]="field.fixed"
                        [instant]="instant()"
                        [verdict]="field.verdict"
                        (finished)="written.emit(field.ask.id)"
                        [texts]="context().texts"
                        [pictures]="context().pictures"
                        (typed)="type(field.ask, $event)"
                        (entered)="enter($event)"
                      />
                    } @else if (item.scale; as scale) {
                      @if (big) {
                        <app-scale-board
                          [scale]="block"
                          [rule]="scale.rule"
                          [things]="scale.things"
                          [closed]="scale.closed"
                          [given]="scale.given"
                        />
                      } @else {
                        <app-scale-line
                          [scale]="block"
                          [rule]="scale.rule"
                          [things]="scale.things"
                          [places]="scale.places"
                          [locked]="locked() || sent()"
                          [closed]="scale.closed"
                          [fixed]="scale.fixed"
                          (moved)="move(scale.ask, $event)"
                        />
                      }
                    } @else if (!item.kind) {
                      <p class="soft">{{ 'game.partMissing' | translate }}</p>
                    }
                    @if (item.ask?.pick === 'many' && !big && !solution()) {
                      <span class="d-box" aria-hidden="true">
                        @if (item.chosen) {
                          <app-icon name="check" />
                        }
                      </span>
                    }
                    @if (item.badge || item.done) {
                      &ngsp;<span class="d-badge">
                        @if (item.done) {
                          <span class="d-good"
                            ><app-icon name="check" />{{ 'parts.already' | translate }}</span
                          >
                        }
                        @if (item.right) {
                          <span class="d-good"
                            ><app-icon name="check" />{{ 'result.correctOne' | translate }}</span
                          >
                        } @else if (item.right === false && item.chosen) {
                          <span class="d-bad"
                            ><app-icon name="cross" />{{ 'result.wrong' | translate }}</span
                          >
                        }
                        @if (item.chosen && (sent() || solution())) {
                          <span>&ngsp;{{ 'answer.yours' | translate }}</span>
                        } @else if (item.chosen && item.right === null && !item.fixed) {
                          <span>&ngsp;{{ 'answer.notSent' | translate }}</span>
                        }
                        @if (item.count !== null) {
                          <span>
                            {{ item.count }}
                            <span class="visually-hidden">{{
                              (item.count === 1 ? 'host.answerWord' : 'host.answersWord')
                                | translate
                            }}</span>
                          </span>
                        }
                      </span>
                    }
                  </div>
                } @empty {
                  <div class="di d-ghost"></div>
                }
              </div>
            }
          </div>
        }
      }
    </div>
  `,
  styleUrls: ['./design-view.css', './design-card.css', './design-stage.css', './design-large.css'],
  host: { '[class.tall]': 'tall()' },
})
export class DesignView {
  readonly design = input.required<Design>();
  readonly screen = input.required<'stage' | 'phone'>();
  /** The big screen's look, in a page that scrolls: as high as its content, not as a box. */
  readonly tall = input(false);
  /** What is chosen or sent. */
  readonly answer = input<DesignAnswer | null>(null);
  /** Nothing more can be chosen. */
  readonly locked = input(false);
  /** The server has the answer. */
  readonly sent = input(false);
  /** Closed, and the host has not judged all of the answer. */
  readonly pending = input(false);
  /** Once the question is closed. */
  readonly solution = input<DesignSolution>();
  readonly counts = input<DesignCounts>();
  /** Everyone's pins, for the host once closed. */
  readonly given = input<DesignGiven>();
  /** How this player's answer was judged, once closed, and what a part gives at most. */
  readonly result = input<Scored>();
  readonly maxPoints = input<number>();
  /** How many players answered. */
  readonly total = input(0);
  /** Where sound and video play; on a phone without it they can be played. */
  readonly playback = input<'host' | 'players'>();
  /** With clues: the step that is shown now. */
  readonly step = input<number>();
  /** The first sound or video plays by itself: on the big screen, while the question is open. */
  readonly autoplay = input(false);
  /** Filled in from the start: shown as done, and cannot be changed. */
  readonly fixed = input<FixedParts>({});
  /** Right or wrong is told part by part while open, see ADR 0034. */
  readonly instant = input(false);
  /** The parts that were answered, which cannot be changed, and what is told of them. */
  readonly answered = input<FixedParts>({});
  readonly judged = input<JudgedParts>();
  /** Also show empty blocks, as dashed boxes. */
  readonly ghosts = input(false);

  /** The ask whose written answer is done. */
  readonly written = output<string>();
  /** The whole answer as it is after a press. Nothing is sent by it. */
  readonly choose = output<DesignAnswer>();
  /** Enter asks to send: the question is one written part, and nothing else. */
  readonly entered = output<void>();
  /** What the button to send says; null where nothing can be sent. */
  readonly button = output<DesignButton | null>();

  /** Asked whether to send with parts missing, for this many filled in. */
  private readonly sure = signal<{ done: number; at: number } | null>(null);
  /** The mark that is being named. */
  private readonly selected = signal<{ ask: string; mark: string } | null>(null);
  /** The mark last named, which the next one is near. */
  private lastNamed: string | null = null;
  /** The entries of the lists that `type` and `name` choose from, by ask id. */
  protected readonly lists = signal<Record<string, ListItem[]>>({});
  /** The asks whose list did not come, and how often it has been asked for again. */
  protected readonly failed = signal<Record<string, boolean>>({});
  protected readonly attempt = signal(0);
  protected readonly nameOf = computed(() => {
    const names = new Map(
      Object.values(this.lists())
        .flat()
        .map(({ id, name }) => [id, name]),
    );
    return (id: string) => names.get(id) ?? this.maps.nameOf(id);
  });
  /** What a field that covers the page shows of the question. */
  protected readonly context = computed(() => {
    const blocks = blocksOf(this.design()).filter(
      (block) => !this.design().asks.some((ask) => ask.blocks.includes(block.id)),
    );
    return {
      texts: blocks.flatMap((block) => (block.block === 'text' && block.text ? [block.text] : [])),
      pictures: blocks.filter((block) => block.block === 'media' && block.file && !clipOf(block)),
    };
  });

  /** The first sound or video with something new: what plays by itself. */
  protected readonly starts = computed(() => {
    const step = this.step() ?? 1;
    return blocksOf(this.design()).find(
      (block) =>
        clipOf(block) &&
        !block.hidden &&
        (step === 1 ||
          block.step === step ||
          block.parts?.some((part) => part.step === step && !part.hidden)),
    )?.id;
  });

  /** What cannot be changed: right from before, or answered. */
  private readonly held = computed(() => {
    const held: FixedParts = { ...this.fixed() };
    for (const [ask, parts] of Object.entries(this.answered())) {
      const before = held[ask];
      held[ask] = parts === true || before === true ? true : [...(before ?? []), ...parts];
    }
    return held;
  });

  private readonly namers = viewChildren(DesignNamer);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly maps = inject(MapData);

  private readonly language = inject(TranslateService).currentLang;

  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  /** The groups of choices, where there are several: each then has its letters and name. */
  private readonly groups = computed(() => groupsOf(this.design()));
  protected readonly grouped = computed(() => this.groups().size > 0);
  /**
   * What decides how much room all takes: not what is chosen, or what closing adds, as the
   * countries of flags, whose names have their room from the start.
   */
  private readonly shape = computed(() =>
    JSON.stringify([this.design(), this.ghosts()], function (this: DesignBlock, key, value) {
      return key === 'country' && this.block === 'media' ? undefined : value;
    }),
  );

  protected readonly rows = computed(() => {
    const { rows, asks } = this.design();
    const big = this.screen() === 'stage';
    const ghosts = this.ghosts();
    const answer = this.answer();
    const solution = this.solution();
    const counts = this.counts();
    const lists = this.lists();
    const fixed = this.fixed();
    const held = this.held();
    const judged = this.judged();
    const typed = asks.filter((ask) => ask.do === 'type');
    const language = this.language() ?? 'en';
    const groups = this.groups();
    const names = new Set([...groups.values()].map((group) => group.textId));
    // The letters given so far, by ask: they begin anew in each.
    const letters = new Map<string, number>();
    const letterOf = (ask: Ask) => {
      const next = letters.get(ask.id) ?? 0;
      letters.set(ask.id, next + 1);
      return next;
    };
    // What is placed on a scale is shown by the scale, wherever it stands in the design.
    const places = asks.filter((ask) => ask.do === 'place');
    const onScale = new Set(places.flatMap((ask) => ask.blocks));
    // Nor what is dragged, or dragged to: the board shows both.
    const boards = asks.filter((ask) => ask.do === 'drag').map((ask) => this.boardOf(ask));
    const turns = turnsOf(this.design());
    const elsewhere = new Set([...onScale, ...boards.flatMap((board) => board.blocks)]);
    const areaOf = (area: Area, alone: boolean) => {
      const items = area.blocks
        .filter((block) => !elsewhere.has(block.id) && (ghosts || full(block)))
        .map((block) => {
          const kind =
            clipOf(block) ?? (Object.hasOwn(BLOCKS, block.block) ? BLOCKS[block.block] : null);
          const answered = asks.find(
            (ask) => Object.hasOwn(ACTS, ask.do) && ask.blocks.includes(block.id),
          );
          // A map is answered on itself, and a field is typed in; all else is a card to press.
          const ask = kind === 'map' || kind === 'field' || kind === 'scale' ? undefined : answered;
          const chosen = !!ask && !!(answer?.[ask.id] as string[] | undefined)?.includes(block.id);
          const told = ask && (solution ?? judged?.solution)?.[ask.id];
          const right =
            ask && (solution || told) ? !!(told as string[] | undefined)?.includes(block.id) : null;
          const count = ask && counts ? (counts[ask.id]?.[block.id] ?? 0) : null;
          const whole = !!answered && held[answered.id] === true;
          const before = !!answered && fixed[answered.id] === true;
          return {
            block,
            // Hidden, a flag has only this size, so that its card is laid out as when it comes.
            flag:
              isFlag(block) ||
              (!!block.hidden &&
                block.block === 'media' &&
                !block.kind &&
                block.width === 3 &&
                block.height === 2),
            country: block.country ? countryName(block.country, language) : '',
            ask,
            fixed: !!ask && whole,
            done: !!ask && before && chosen && !solution,
            chosen,
            right,
            count,
            badge: right || count !== null || chosen,
            // A clue that is to come: its room, and when.
            kind: block.hidden && block.step ? ('soon' as const) : kind,
            map: kind === 'map' && block.view ? this.mapOf(block, answered) : null,
            field:
              kind === 'field' && answered
                ? {
                    ask: answered,
                    value: answer?.[answered.id] as string | number | undefined,
                    items: this.itemsOf(block, answered, lists),
                    right: (solution?.[answered.id] as TypedRight | undefined) ?? null,
                    given: this.given()?.[answered.id],
                    number: typed.length > 1 ? typed.indexOf(answered) + 1 : 0,
                    fixed: before && !solution,
                    held: whole,
                    verdict: judged?.solution[answered.id]
                      ? {
                          right: judged.solution[answered.id] as TypedRight,
                          share: (judged.shares[answered.id] as number | undefined) ?? null,
                        }
                      : null,
                  }
                : null,
            scale: kind === 'scale' ? this.scaleOf(block, places) : null,
            empty: !full(block),
            letter: ask ? letterOf(ask) : 0,
            names: names.has(block.id),
          };
        });
      const taking = items.map((item) => turns.get(item.block.id));
      const lines = linesOf(taking);
      const placed = items.map((item, i) => ({
        ...item,
        off: !!taking[i]?.off,
        line: lines?.[i] ?? null,
        column: null as string | null,
      }));
      // A picture takes the height that is over, on the big screen.
      const tracks = lines
        ? Array.from({ length: Math.max(...lines) }, (_, at) =>
            big &&
            items.some(
              (item, i) =>
                lines[i] === at + 1 && ['picture', 'video', 'map'].includes(item.kind ?? ''),
            )
              ? 'minmax(0, 1fr)'
              : 'auto',
          ).join(' ')
        : null;
      const asked = items.filter((item) => item.ask);
      // Also a picture that is still to come.
      const pictured = items.some((item) =>
        ['picture', 'video', 'map', 'scale'].includes(
          clipOf(item.block) ?? BLOCKS[item.block.block],
        ),
      );
      const many = asked.length;
      // Short words of several groups stand two by two on a phone, and on the big screen, whose
      // height is what runs out, beside each other: there whatever their length, so that nothing
      // moves when hidden words appear.
      const short = asked.every(
        ({ kind, block }) => kind === 'words' && (block.text?.length ?? 0) <= 16,
      );
      const columns = !many
        ? 1
        : groups.size && !pictured && (big || short)
          ? !big
            ? Math.min(2, many)
            : alone
              ? many <= 4
                ? many
                : Math.ceil(many / 2)
              : Math.min(2, many)
          : pictured
            ? !big
              ? Math.min(2, many)
              : alone
                ? many <= 4
                  ? many
                  : Math.ceil(many / 2)
                : Math.min(2, many)
            : big && alone && many > 1
              ? 2
              : 1;
      const longest = Math.max(0, ...items.map((item) => item.block.text?.length ?? 0));
      const length = many ? size(16, 40, longest) : size(50, 120, longest);
      return {
        id: area.id,
        group: (asked[0] && groups.get(asked[0].ask!.id)) ?? null,
        items: placed,
        tracks,
        asked: !!many,
        pictured,
        lines: many ? Math.ceil(many / columns) + items.length - many : 0,
        columns,
        shape: `da d-cols-${columns} d-length-${length}`,
      };
    };
    // Without the areas that held only what a scale or a board shows.
    const shown = (groups.size ? apart(rows, asks) : rows)
      .map((row, at) => ({
        at,
        row: row.filter(
          (area) => !area.blocks.length || area.blocks.some((block) => !elsewhere.has(block.id)),
        ),
      }))
      .filter(({ row }) => row.length);
    const built = shown.map(({ row, at }) => ({
      at,
      areas: row.map((area) => areaOf(area, row.length === 1)),
    }));
    // How many answers that are pictures stand beside each other, also hidden ones.
    const beside =
      big && !this.tall()
        ? Math.max(
            0,
            ...built.flatMap(({ areas }) =>
              areas.map((area) =>
                area.items.some((item) => item.ask && isPicture(item.block)) ? area.columns : 0,
              ),
            ),
          )
        : 0;
    const made = built.map(({ at, areas: stacked }) => {
      const areas = stacked.map((area) => abreast(area, beside));
      const pictured = areas.some((area) => area.pictured);
      const lines = Math.max(...areas.map((area) => area.lines));
      // On the big screen a row's height is by what it is, never by the length of its texts, so
      // that nothing moves when hidden texts appear.
      const pictureLines = pictured
        ? Math.max(...areas.map((area) => (area.pictured ? area.lines || 1 : 0)))
        : 0;
      return {
        at,
        board: null,
        areas,
        pictured,
        lines,
        // Several groups of answers would else be squeezed by a picture.
        // Pictures that stand abreast above picture answers leave those the larger share.
        grow: big
          ? pictured
            ? !lines && !groups.size && areas.some((area) => area.abreast)
              ? 2.8
              : 3.5 * pictureLines
            : lines * (groups.size ? 2 : 1)
          : null,
      };
    });
    // A board stands where the first of what it shows stood.
    const all = [...made, ...boards.map((board) => this.boardRow(board, big))];
    return all.sort((a, b) => a.at - b.at || Number(!a.board) - Number(!b.board));
  });

  /** What a `drag` ask moves and where to, with all the blocks that this takes from the rows. */
  private boardOf(ask: Ask) {
    const { rows } = this.design();
    const blocks = new Map(blocksOf(this.design()).map((each) => [each.id, each]));
    const areas = new Map(rows.flat().map((area) => [area.id, area]));
    const ghosts = this.ghosts();
    const shown = (ids: string[]) =>
      ids.flatMap((id) => {
        const block = blocks.get(id);
        return block && (ghosts || full(block)) ? [block] : [];
      });
    const to = ask.to ?? [];
    const sort = to.some((id) => areas.has(id));
    const goals = to.map((id) => ({
      id,
      blocks: shown(sort ? (areas.get(id)?.blocks ?? []).map((block) => block.id) : [id]),
    }));
    const taken = [
      ...ask.blocks,
      ...(sort ? to.flatMap((id) => areas.get(id)?.blocks.map((block) => block.id) ?? []) : to),
    ];
    return {
      ask,
      kind: sort ? ('sort' as const) : ('pairs' as const),
      things: shown(ask.blocks),
      goals: goals.filter((goal) => goal.blocks.length),
      blocks: taken,
      at: rows.findIndex((row) =>
        row.some((area) => area.blocks.some((block) => taken.includes(block.id))),
      ),
    };
  }

  private boardRow(board: ReturnType<DesignView['boardOf']>, big: boolean) {
    const { id } = board.ask;
    const solution = this.solution()?.[id] as Placing | undefined;
    const max = this.maxPoints();
    // By the number right, no thing has points of its own.
    const worth = max === undefined ? null : worthOfPart(this.design(), board.ask, max);
    return {
      at: board.at,
      board: {
        ...board,
        value: (this.answer()?.[id] as Placing | undefined) ?? {},
        fixed: fixedOf(this.held(), board.ask),
        judged: this.judgedThings(board.ask),
        // While the question is read, the things are not there yet.
        locked: this.locked() || this.sent() || board.things.some((block) => block.hidden),
        solution,
        shares: worth !== null ? this.thingShares(board.ask) : undefined,
        worth: worth ?? 0,
      },
      areas: [],
      pictured: false,
      lines: 0,
      grow: big ? 4 + Math.ceil(board.goals.length / 4) * 2 : null,
    };
  }

  /** The things that were answered now: where each belongs, or null while that is asked for. */
  private judgedThings({ id }: Ask): Record<string, { place: string; share: number } | null> {
    const solution = this.judged()?.solution[id] as Placing | undefined;
    const shares = this.judged()?.shares[id] as Record<string, number> | undefined;
    return Object.fromEntries(
      fixedOf(this.answered(), { id, blocks: [] } as unknown as Ask, []).map((thing) => [
        thing,
        solution?.[thing] ? { place: solution[thing], share: shares?.[thing] ?? 0 } : null,
      ]),
    );
  }

  /** How right each thing of a board is, where the result says. */
  private thingShares({ id, blocks }: Ask): Record<string, number> | undefined {
    const result = this.result();
    if (result?.shares) {
      // What was missed is left out by the server, and with it all of an ask.
      return (result.shares[id] ?? {}) as Record<string, number>;
    }
    // One thing is one part, whose share is the answer's. An answer to several from before each
    // was counted alone says nothing of them.
    return partsOf(this.design(), null).count === 1 && result?.share !== undefined
      ? { [blocks[0]]: result.share }
      : undefined;
  }

  protected drag(ask: Ask, placing: Placing): void {
    this.act(ask, Object.keys(placing).length ? placing : null);
  }

  constructor() {
    const language = this.language;
    const fit = () => this.fit();
    useDesignTexts();
    const maps = this.maps;
    // The lists to choose from, and the names of what is chosen and right.
    effect(() => {
      language();
      this.attempt();
      for (const ask of this.design().asks) {
        const lists = this.listsFor(ask);
        if (lists.length) {
          const failed = (value: boolean) =>
            this.failed.update((all) => ({ ...all, [ask.id]: value }));
          const marked = ask.do === 'name' ? marksOf(this.design(), ask).map(markId) : [];
          maps.items(lists, marked).then(
            (items) => {
              failed(false);
              this.lists.update((all) => ({ ...all, [ask.id]: items }));
            },
            () => failed(true),
          );
        }
      }
    });
    effect(() => {
      // Nothing is being named once the answer is in or the question is closed.
      if (this.locked() || this.sent() || this.solution()) {
        this.selected.set(null);
      }
    });
    effect(() => this.button.emit(this.buttonNow()));
    let end: (() => void) | null = null;
    // The map and its field cover what the keyboard leaves, while one is being named.
    afterRenderEffect(() => {
      const open = !!this.selected();
      const inner = this.view().nativeElement.querySelector<HTMLElement>(
        '.d-inner:has(app-design-namer)',
      );
      if (open && inner) {
        end ??= sheet(inner);
      } else {
        end?.();
        end = null;
      }
    });
    inject(DestroyRef).onDestroy(() => end?.());
    // While reading, the map is hidden: its files are on the way when it appears. A failure shows
    // then.
    effect(() => {
      const coming = this.design()
        .rows.flat()
        .some((area) => area.blocks.some((block) => block.block === 'map' && block.hidden));
      if (coming) {
        maps.load().catch(() => undefined);
      }
    });
    afterRenderEffect(() => {
      this.shape();
      this.screen();
      language();
      fit();
    });
    // Closing adds what is right and the nearest answers, and each ruling after it may add more.
    // Where texts have the whole height, that may be more than there is room for: only then are
    // they fitted again, so that what fits keeps its size and nothing moves.
    afterRenderEffect(() => {
      this.solution();
      this.given();
      this.lists();
      const view = this.view().nativeElement;
      if (
        this.screen() === 'stage' &&
        view.scrollHeight > view.clientHeight + 1 &&
        !view.querySelector('.dr.d-answers, .dr.d-pictured')
      ) {
        fit();
      }
    });
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    afterRenderEffect(() => sized?.observe(this.view().nativeElement.parentElement!));
    inject(DestroyRef).onDestroy(() => sized?.disconnect());
    // A lower window does not change the box.
    addEventListener('resize', fit);
    inject(DestroyRef).onDestroy(() => removeEventListener('resize', fit));
    // A font that arrives later changes what fits.
    void document.fonts?.ready.then(fit);
  }

  /** What `app-map` gets for a map block, which `ask` may answer on. */
  private mapOf(block: DesignBlock, ask: Ask | undefined) {
    const solution = this.solution();
    const stage = this.screen() === 'stage';
    const naming = ask?.do === 'name' ? ask : null;
    const done = !!ask && !naming && this.fixed()[ask.id] === true && !solution;
    const open = !!ask && !done && !stage && !solution && !this.sent() && !this.locked();
    const ids = (block.marks ?? []).map(markId);
    const shares = naming && (this.judged()?.shares[naming.id] as Record<string, number>);
    const told = naming && (this.judged()?.solution[naming.id] as Record<string, string>);
    const fixedMarks = naming ? fixedOf(this.fixed(), naming, ids) : [];
    const selected = this.selected();
    const focus = naming && selected?.ask === naming.id ? selected.mark : null;
    return {
      ask,
      naming,
      focus,
      done,
      fixedMarks,
      shares: shares || {},
      told: told || {},
      looks: naming
        ? looksOf(block.marks ?? [], {
            named: this.named(naming),
            chosen: focus,
            closed: !!solution,
            stage,
            counts: this.counts()?.[naming.id],
            total: this.total(),
            fixed: fixedMarks,
            shares: shares || undefined,
            told: told || undefined,
          })
        : {},
      block: {
        view: block.view!,
        country: block.country,
        layers: block.layers ?? [],
        marks: block.marks,
        asked: !!ask,
      },
      use: stage
        ? ('still' as const)
        : open
          ? naming
            ? ('name' as const)
            : ('pin' as const)
          : ('look' as const),
      pin:
        (ask && !naming && !stage ? (this.answer()?.[ask.id] as Pin | undefined) : undefined) ??
        null,
      right: (ask && !naming ? (solution?.[ask.id] as Target | undefined) : undefined) ?? null,
      others:
        (ask && !naming && solution ? this.given()?.[ask.id] : undefined)?.map(
          ({ answer, share }) => ({ ...(answer as Pin), share }),
        ) ?? [],
    };
  }

  /** What a scale shows, if something is placed on it. */
  private scaleOf(block: DesignBlock, places: Ask[]) {
    const ask = places.find((each) => each.on === block.id);
    if (!ask) {
      return null;
    }
    const blocks = new Map(blocksOf(this.design()).map((each) => [each.id, each]));
    // Not those that are still empty, in the studio's preview.
    const things = ask.blocks.flatMap((id) => {
      const thing = blocks.get(id);
      return thing && (thing.hidden || thing.text || thing.file) ? [thing] : [];
    });
    const values = this.solution()?.[ask.id] as Places | undefined;
    const result = this.result();
    // One thing is one part, whose share is the answer's.
    const shares =
      result?.shares?.[ask.id] ??
      (partsOf(this.design(), null).count === 1 && result?.share !== undefined
        ? { [ask.blocks[0]]: result.share }
        : undefined);
    const given = this.maxPoints();
    const max = given === undefined ? null : worthOfPart(this.design(), ask, given);
    // Of a question with one part, the answer's points say it, with what speed took of them.
    const points =
      shares && max !== null && partsOf(this.design(), null).count > 1
        ? Object.fromEntries(
            Object.entries(shares).map(([id, share]) => [id, Math.floor(share * max)]),
          )
        : undefined;
    return {
      ask,
      rule: ask.rule ?? 'near',
      things,
      fixed: fixedOf(this.fixed(), ask),
      places: (this.answer()?.[ask.id] as Places | undefined) ?? null,
      closed: values ? { values, shares, points } : undefined,
      // Unknown in the history, which is not the same as none.
      given: this.given()?.[ask.id]?.map(({ answer, nickname, share }) => ({
        nickname,
        share,
        places: answer as Places,
      })),
    };
  }

  private listsFor(ask: Ask): string[] {
    if (ask.do === 'name') {
      return listsOf(marksOf(this.design(), ask));
    }
    const field = blocksOf(this.design()).find((block) => block.id === ask.blocks[0]);
    return ask.do === 'type' && typeof field?.list === 'string' ? [field.list] : [];
  }

  private itemsOf(
    block: DesignBlock,
    ask: Ask,
    lists: Record<string, ListItem[]>,
  ): ListItem[] | null {
    return Array.isArray(block.list)
      ? block.list.map((text) => ({ id: text, name: text }))
      : (lists[ask.id] ?? null);
  }

  protected named(ask: Ask): Record<string, string> {
    return (this.answer()?.[ask.id] as Record<string, string> | undefined) ?? {};
  }

  /** Sends a question of one written part; in one of several, goes on to the next field. */
  protected enter(input: HTMLInputElement): void {
    if (partsOf(this.design(), null).count === 1) {
      input.blur();
      this.entered.emit();
      return;
    }
    const fields = [
      ...this.view().nativeElement.querySelectorAll<HTMLInputElement>('app-design-field input'),
    ];
    const next = fields[fields.indexOf(input) + 1];
    if (next) {
      next.focus();
    } else {
      input.blur();
    }
  }

  private buttonNow(): DesignButton | null {
    const design = this.design();
    if (this.screen() !== 'phone' || this.solution() || this.sent()) {
      return null;
    }
    const { count, done } = partsOf(design, this.answer());
    const ask = design.asks[0];
    if (count > 1) {
      const missing = count - done;
      return {
        key: !done
          ? 'parts.sendFirst'
          : missing && this.sure()?.done === done
            ? 'parts.sendAnyway'
            : 'parts.done',
        params: { done, count, missing },
        ready: done > 0,
        press: () => !missing || this.confirmed(done),
      };
    }
    // What to do before there is anything to send.
    const first: Record<string, string> = {
      click: ask?.pick === 'many' ? 'answer.pickFirst' : 'answer.pickOne',
      pin: 'map.placeFirst',
      type: 'parts.typeFirst',
      name: 'parts.nameFirst',
      place: 'parts.placeFirst',
      drag: 'parts.dragFirst',
    };
    // Where only what is in a list counts, writing is not enough.
    const field = blocksOf(design).find((block) => block.id === ask?.blocks[0]);
    if (ask?.do === 'type' && field?.list) {
      first['type'] = 'parts.chooseFirst';
    }
    return ask && Object.hasOwn(first, ask.do)
      ? {
          key: done ? 'answer.send' : first[ask.do],
          params: { count },
          ready: !!done,
          press: () => true,
        }
      : null;
  }

  /** The first press asks, in the button; a double press must not answer what it has just asked. */
  private confirmed(done: number): boolean {
    const sure = this.sure();
    if (sure?.done !== done) {
      this.sure.set({ done, at: performance.now() });
      return false;
    }
    return performance.now() - sure.at >= SETTLE;
  }

  protected again(): void {
    this.failed.set({});
    this.attempt.update((n) => n + 1);
  }

  private act(ask: Ask, value: AnswerValue | null): void {
    if (!this.locked() && !this.sent() && this.held()[ask.id] !== true) {
      this.choose.emit(ACTS[ask.do](ask, this.answer(), value));
    }
  }

  protected move(ask: Ask, places: Places): void {
    this.act(ask, Object.keys(places).length ? places : null);
  }

  protected type(ask: Ask, value: string | number | null): void {
    this.act(ask, value);
  }

  protected select(ask: Ask, mark: string | null): void {
    if (mark && fixedOf(this.held(), ask, [mark]).includes(mark)) {
      return;
    }
    if (mark) {
      this.selected.set({ ask: ask.id, mark });
      // Within the press, or a phone does not bring up its keyboard.
      this.changes.detectChanges();
      this.namers()
        .find((namer) => namer.askId() === ask.id)
        ?.focus();
    } else {
      this.back();
    }
  }

  protected take(ask: Ask, name: string | null): void {
    const mark = this.selected()?.mark;
    if (!mark) {
      return;
    }
    const names = { ...this.named(ask) };
    if (name) {
      names[mark] = name;
      this.lastNamed = mark;
    } else {
      delete names[mark];
    }
    this.act(ask, Object.keys(names).length ? names : null);
  }

  /** Back to the whole map, with the focus on the way to the next one. */
  protected back(): void {
    this.selected.set(null);
    this.changes.detectChanges();
    const view = this.view().nativeElement;
    (view.querySelector<HTMLElement>('.d-next') ?? view.querySelector('canvas'))?.focus({
      preventScroll: true,
    });
  }

  protected next(ask: Ask): void {
    const map = blocksOf(this.design()).find((block) => block.id === ask.blocks[0])!;
    const { west, east, south, north } = map.view!;
    const mark = nextMark(
      (map.marks ?? []).filter(
        (mark) => !fixedOf(this.held(), ask, [markId(mark)]).includes(markId(mark)),
      ),
      this.named(ask),
      this.lastNamed,
      (mark) => ('area' in mark ? this.maps.position(mark.area) : mark),
      { lat: (south + north) / 2, lon: (west + east) / 2 },
    );
    this.select(ask, mark);
  }

  protected place(ask: Ask, pin: Pin): void {
    this.act(ask, pin);
  }

  protected press(ask: Ask, block: DesignBlock): void {
    if (!this.locked() && !block.hidden && full(block) && this.held()[ask.id] !== true) {
      this.choose.emit(ACTS[ask.do](ask, this.answer(), block.id));
    }
  }

  /**
   * On a phone, a group whose words would be broken two by two stands one below the other.
   * Measured before the answers are painted. Once closed, a group stays as it stood.
   */
  private fitWords(view: HTMLElement): void {
    for (const area of view.querySelectorAll<HTMLElement>('.da')) {
      if (!this.solution()) {
        area.classList.remove('d-below');
      }
      if (this.grouped() && [...area.querySelectorAll('.dc .d-words')].some(broken)) {
        area.classList.add('d-below');
      }
    }
  }

  /**
   * On a phone, a map above answers to press gives way, so that they are in view. Measured when the
   * question or the window changes, not after a press: nothing moves under a finger.
   */
  private fitMap(view: HTMLElement): void {
    view.style.removeProperty('--map-room');
    const map = view.querySelector('.d-map');
    const last = [...view.querySelectorAll('.d-press')].at(-1);
    if (!map || !last || !(map.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      return;
    }
    let port = view.parentElement;
    while (port && !/auto|scroll/.test(getComputedStyle(port).overflowY)) {
      port = port.parentElement;
    }
    if (!port) {
      return;
    }
    // The studio's preview is scaled down.
    const box = port.getBoundingClientRect();
    const scale = box.height / port.offsetHeight || 1;
    const below = (last.closest('.dc')!.getBoundingClientRect().bottom - box.top) / scale;
    const high = map.getBoundingClientRect().height / scale;
    const room = port.clientHeight - below - port.scrollTop + high;
    view.style.setProperty('--map-room', `${Math.floor(room) - 4}px`);
  }

  /**
   * Shrinks text until all is in its room: first the texts that are not answers, which are there
   * from the start and must not change later, then the answers. Those texts have half of the height
   * where something below takes the rest, as options, a picture or a map, and otherwise all of it.
   * What does not fit even then makes the view scroll, and nothing is cut.
   */
  private fit(): void {
    const view = this.view().nativeElement;
    view.classList.remove('d-loose', 'd-named');
    view.style.removeProperty('--k');
    view.style.removeProperty('--a');
    if (this.tall()) {
      return;
    }
    if (this.screen() !== 'stage') {
      this.fitWords(view);
      this.fitMap(view);
      return;
    }
    const all = (selector: string) => [...view.querySelectorAll<HTMLElement>(selector)];
    const over = (element: HTMLElement) => element.scrollHeight > element.clientHeight + 1;
    const shrink = (name: string, tooBig: () => boolean) => {
      for (let step = 20; step >= 6; step--) {
        view.style.setProperty(name, String(step / 20));
        if (!tooBig()) {
          return true;
        }
      }
      return false;
    };
    const high = (rows: HTMLElement[]) => rows.reduce((sum, row) => sum + row.offsetHeight, 0);
    const rows = all('.dr');
    let tooHigh = () =>
      high(all('.dr:not(.d-answers, .d-pictured)')) > view.clientHeight * 0.5 ||
      all('.dr.d-pictured:not(.d-answers)').some(over);
    if (!all('.dr.d-answers, .dr.d-pictured').length) {
      const fields = all('app-design-field').length;
      // Several fields are set closer to their names, and closing adds beside them, not under.
      view.classList.toggle('d-named', fields > 1);
      const style = getComputedStyle(view);
      // Under a single field, closing may add a line, of the nearest numbers.
      const line = fields === 1 && !all('.d-nearest').length;
      const besides =
        (line ? parseFloat(style.fontSize) * 1.5 : 0) +
        (rows.length - 1) * parseFloat(style.rowGap) +
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom);
      tooHigh = () => high(rows) + besides > view.clientHeight;
    }
    // The words of a page are large, and none of them is to be broken for it.
    const page = !this.design().asks.length;
    const plain = shrink('--k', () => tooHigh() || (page && all('.d-words').some(broken)));
    // Words that reach under what is said of an answer make its card no higher. With one group the
    // cards are as they were.
    const covered = (card: HTMLElement) => {
      const words = card.querySelector<HTMLElement>(':scope > .d-words');
      const { paddingTop, paddingBottom } = getComputedStyle(card);
      const room = card.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
      return !!words && words.offsetHeight > room + 1;
    };
    const answers = shrink(
      '--a',
      () => all('.dr.d-answers, .dc').some(over) || (this.grouped() && all('.dc').some(covered)),
    );
    if (!plain || !answers) {
      view.classList.add('d-loose');
    }
  }
}
