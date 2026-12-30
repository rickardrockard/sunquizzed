import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { MediaImage } from '../blocks/media-image';
import {
  Area,
  Ask,
  Design,
  DesignAnswer,
  DesignBlock,
  DesignCounts,
  DesignSolution,
} from './design';
import { ACTS, BLOCKS } from './registry';

/** Which size of text: by the length of the longest, up to the first of these, the second, or more. */
const size = (short: number, medium: number, length: number) =>
  length <= short ? 0 : length <= medium ? 1 : 2;

const full = (block: DesignBlock) =>
  !!(block.hidden || (BLOCKS[block.block] === 'picture' ? block.file : block.text?.trim()));

/**
 * A question's design, on the host's screen, a player's phone and as the studio's preview. It takes
 * its size from its box. The page around it sends the answer, and with `pick` `many` it has the
 * button that does.
 */
@Component({
  selector: 'app-design-view',
  imports: [AnswerMark, Icon, MediaImage, TranslatePipe],
  template: `
    @let big = screen() === 'stage';
    <div #view class="d" [class.ds]="big" [class.dp]="!big">
      @for (row of rows(); track $index) {
        <div
          class="dr"
          [class.d-answers]="row.lines"
          [class.d-pictured]="row.pictured"
          [style.flex-grow]="row.grow"
        >
          @for (area of row.areas; track area.id) {
            <div
              [class]="area.shape"
              [style.max-height.em]="big && !row.pictured && area.asked ? area.lines * 5.5 : null"
            >
              @for (item of area.items; track item.block.id) {
                @let block = item.block;
                <div
                  class="di"
                  [class.dc]="item.ask"
                  [class.d-ghost]="item.empty"
                  [class.d-hidden]="block.hidden"
                  [class.d-chosen]="item.chosen"
                  [class.d-right]="item.right"
                  [class.d-other]="item.right === false"
                >
                  @if (item.ask && !big && !solution()) {
                    <button
                      type="button"
                      class="d-press"
                      [attr.aria-pressed]="item.chosen"
                      [attr.aria-disabled]="locked() || block.hidden || item.empty"
                      (click)="press(item.ask, block)"
                    >
                      <app-answer-mark [index]="item.letter" />&ngsp;
                      @if (item.kind === 'words') {
                        <span class="d-words">{{ block.text }}</span>
                      } @else {
                        <span class="visually-hidden">{{ 'media.imageAlt' | translate }}</span>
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
                        />
                      } @else {
                        <span
                          class="d-space"
                          [style.aspect-ratio]="(block.width ?? 4) / (block.height ?? 3)"
                        ></span>
                      }
                    </div>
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
                  @if (item.badge) {
                    &ngsp;<span class="d-badge">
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
                      }
                      @if (item.count !== null) {
                        <span>
                          {{ item.count }}
                          <span class="visually-hidden">{{
                            (item.count === 1 ? 'host.answerWord' : 'host.answersWord') | translate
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
    </div>
  `,
  styleUrls: ['./design-view.css', './design-card.css', './design-stage.css'],
})
export class DesignView {
  readonly design = input.required<Design>();
  readonly screen = input.required<'stage' | 'phone'>();
  /** What is chosen or sent. */
  readonly answer = input<DesignAnswer | null>(null);
  /** Nothing more can be chosen. */
  readonly locked = input(false);
  /** The server has the answer. */
  readonly sent = input(false);
  /** Once the question is closed. */
  readonly solution = input<DesignSolution>();
  readonly counts = input<DesignCounts>();
  /** How many players answered. */
  readonly total = input(0);
  /** Also show empty blocks, as dashed boxes. */
  readonly ghosts = input(false);

  /** The whole answer as it is after a press; with `pick` `one`, send it at once. */
  readonly choose = output<DesignAnswer>();

  private readonly view = viewChild.required<ElementRef<HTMLElement>>('view');
  /** What decides how much room all takes: not what is chosen, or what closing adds. */
  private readonly shape = computed(() => JSON.stringify([this.design(), this.ghosts()]));

  protected readonly rows = computed(() => {
    const { rows, asks } = this.design();
    const big = this.screen() === 'stage';
    const ghosts = this.ghosts();
    const answer = this.answer();
    const solution = this.solution();
    const counts = this.counts();
    let letters = 0;
    const areaOf = (area: Area, alone: boolean) => {
      const items = area.blocks
        .filter((block) => ghosts || full(block))
        .map((block) => {
          const ask = asks.find(
            (ask) => Object.hasOwn(ACTS, ask.do) && ask.blocks.includes(block.id),
          );
          const chosen = !!ask && !!(answer?.[ask.id] as string[] | undefined)?.includes(block.id);
          const right =
            ask && solution
              ? !!(solution[ask.id] as string[] | undefined)?.includes(block.id)
              : null;
          const count = ask && counts ? (counts[ask.id]?.[block.id] ?? 0) : null;
          return {
            block,
            ask,
            chosen,
            right,
            count,
            badge: right || count !== null || (chosen && (this.sent() || !!solution)),
            kind: Object.hasOwn(BLOCKS, block.block) ? BLOCKS[block.block] : null,
            empty: !full(block),
            letter: ask ? letters++ : 0,
          };
        });
      const asked = items.filter((item) => item.ask);
      const pictured = items.some((item) => item.kind === 'picture');
      const many = asked.length;
      const columns = !many
        ? 1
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
        items,
        asked: !!many,
        pictured,
        lines: many ? Math.ceil(many / columns) + items.length - many : 0,
        shape: `da d-cols-${columns} d-length-${length}`,
      };
    };
    return rows.map((row) => {
      const areas = row.map((area) => areaOf(area, row.length === 1));
      const pictured = areas.some((area) => area.pictured);
      const lines = Math.max(...areas.map((area) => area.lines));
      // On the big screen a row's height is by what it is, never by the length of its texts, so
      // that nothing moves when hidden texts appear.
      const pictureLines = pictured
        ? Math.max(...areas.map((area) => (area.pictured ? area.lines || 1 : 0)))
        : 0;
      return {
        areas,
        pictured,
        lines,
        grow: big ? (pictured ? 3.5 * pictureLines : lines) : null,
      };
    });
  });

  constructor() {
    const language = inject(TranslateService).currentLang;
    const fit = () => this.fit();
    afterRenderEffect(() => {
      this.shape();
      this.screen();
      language();
      fit();
    });
    // The box, not the window: the studio's preview changes size by itself.
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    afterRenderEffect(() => sized?.observe(this.view().nativeElement.parentElement!));
    inject(DestroyRef).onDestroy(() => sized?.disconnect());
    // A font that arrives later changes what fits.
    void document.fonts?.ready.then(fit);
  }

  protected press(ask: Ask, block: DesignBlock): void {
    if (!this.locked() && !block.hidden && full(block)) {
      this.choose.emit(ACTS[ask.do](ask, this.answer(), block.id));
    }
  }

  /**
   * Shrinks text until all is in its room: first the texts that are not answers, which are there
   * from the start and must not change later, then the answers. What does not fit even then makes
   * the view scroll, and nothing is cut.
   */
  private fit(): void {
    const view = this.view().nativeElement;
    view.classList.remove('d-loose');
    view.style.removeProperty('--k');
    view.style.removeProperty('--a');
    if (this.screen() !== 'stage') {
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
    const plain = shrink(
      '--k',
      () =>
        all('.dr:not(.d-answers, .d-pictured)').reduce((sum, row) => sum + row.offsetHeight, 0) >
          view.clientHeight * 0.5 || all('.dr.d-pictured:not(.d-answers)').some(over),
    );
    const answers = shrink('--a', () => all('.dr.d-answers, .dc').some(over));
    if (!plain || !answers) {
      view.classList.add('d-loose');
    }
  }
}
