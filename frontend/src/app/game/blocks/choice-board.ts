import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { OrStored } from '../../quizzes/blocks/or-stored';
import { AnswerMark } from '../../ui/answer-mark';
import { Icon } from '../../ui/icon';
import { Block } from '../game-state';
import { correct, optionKey, options } from './choice';

/** Up to how many characters an answer is short, or of a middling length. */
const SHORT = 16;
const MEDIUM = 40;
const LONG = 60;

/** The steps by which the options give up their size, see the styles. */
const STEPS = 6;
/** The step at the usual size of text. It is kept where even the smallest does not fit. */
const USUAL = 3;

/** The options on the host's screen; once closed, which are right and how many picked each. */
@Component({
  selector: 'app-choice-board',
  imports: [AnswerMark, Icon, OrStored, TranslatePipe],
  template: `
    <ul #list [class]="shape()">
      @for (option of rows(); track option.id) {
        @let key = optionKey(typeId(), option);
        <li [class.right]="option.right === true" [class.other]="option.right === false">
          <app-answer-mark [index]="$index" />
          <span class="grow">
            <span class="verbatim">{{ key | translate | orStored: key : option.text }}</span>
            <!-- The line's room is there from the start: no box grows when the question closes. -->
            @if (option.right) {
              <span class="verdict-line">
                <app-icon name="check" />{{ 'result.correctOne' | translate }}
              </span>
            } @else {
              <span
                class="verdict-line reserved"
                aria-hidden="true"
                [attr.data-word]="'result.correctOne' | translate"
              >
                <app-icon name="check" />
              </span>
            }
          </span>
          <!-- Its width too is there from the start, so that no answer wraps anew. -->
          <span class="number">
            @if (option.count !== null) {
              {{ option.count }}
              <span class="visually-hidden">{{
                (option.count === 1 ? 'host.answerWord' : 'host.answersWord') | translate
              }}</span>
            }
          </span>
          @if (option.count !== null) {
            <span class="share" aria-hidden="true">
              <span [style.width.%]="option.share"></span>
            </span>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: flex;
      /* No growth, and lower options, where a picture above takes the height. */
      flex: var(--board-grow, 1) 0 auto;
      flex-direction: column;
    }
    ul {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1.5vh 1.5vw;
    }
    li {
      position: relative;
      display: flex;
      align-items: center;
      gap: 0.75em;
      min-height: var(--option-height, 3.5em);
      padding: var(--option-padding, 0.6em 0.75em 1em);
      border: var(--border-width-strong) solid var(--color-line);
      border-radius: var(--radius-large);
      background: var(--color-surface);
      box-shadow: var(--shadow-card);
      line-height: var(--line-tight);
    }
    li.right {
      border-color: var(--color-correct);
      background: var(--color-correct-wash);
    }
    li.other {
      box-shadow: none;
      background: transparent;
      color: var(--color-ink-soft);
    }
    app-answer-mark {
      font-size: var(--mark-size, 1em);
    }
    /* Where the options are low, "Correct answer" stands beside the answer if it fits there. */
    .grow {
      display: var(--verdict-display, block);
      flex-wrap: wrap;
      column-gap: 0.75em;
      min-width: 0;
    }
    .verdict-line {
      display: flex;
      align-items: center;
      gap: 0.35em;
      color: var(--color-correct);
      font-weight: var(--font-weight-strong);
      font-size: min(1em, 4.5vw);
      white-space: nowrap;
    }
    .reserved {
      visibility: hidden;
    }
    /* A word that takes its room without being part of the page's text. */
    .reserved::after {
      content: attr(data-word);
    }
    .number {
      min-width: 2.5ch;
      text-align: end;
    }
    .share {
      position: absolute;
      inset: auto 1em 0.35em 4.25em;
      height: 0.375rem;
      border-radius: var(--radius-pill);
      background: var(--color-sunken);
    }
    .share span {
      display: block;
      height: 100%;
      border-radius: var(--radius-pill);
      background: var(--color-edge);
    }
    .right .share span {
      background: var(--color-correct);
    }
    @media (max-width: 50rem) {
      ul {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    /*
     * The host's screen is read across a room: where it has two columns, the options grow into the
     * free height, up to a limit. All rows are as high as each other, and as high open as closed, so
     * that nothing moves when the question closes.
     */
    @media (min-width: 50.01rem) and (min-height: 32rem) {
      ul {
        flex: var(--board-grow, 1) 0 auto;
        grid-auto-rows: 1fr;
        min-height: min-content;
      }
      ul.rows-1 {
        max-height: 28vh;
      }
      ul.rows-2 {
        max-height: 50vh;
      }
      ul.rows-3 {
        max-height: 66vh;
      }
      .verdict-line {
        font-size: min(1em, 1.6vw);
      }
      /* The longer the longest answer and the more rows, the less the text grows. */
      li {
        /* Not at all under a picture, which the height is for. */
        font-size: max(1em, min(var(--size, 0px) * var(--grow, 1) * var(--board-grow, 1), 2.8vw));
      }
      .long,
      .longest {
        row-gap: 1vh;
      }
      .long li,
      .longest li {
        padding-block: 0.45em 0.85em;
      }
      /*
       * Where the screen would scroll, the options give up their growth step by step, and then
       * their room to spare, see fit().
       */
      ul[data-fit='1'] {
        --grow: 0.8;
      }
      ul[data-fit='2'] {
        --grow: 0.6;
      }
      ul[data-fit='3'],
      ul[data-fit='4'],
      ul[data-fit='5'],
      ul[data-fit='6'] {
        --grow: 0;
      }
      ul[data-fit='4'],
      ul[data-fit='5'],
      ul[data-fit='6'] {
        row-gap: 0.6vh;
      }
      ul[data-fit='4'] li,
      ul[data-fit='5'] li,
      ul[data-fit='6'] li {
        gap: 0.4em;
        min-height: 0;
        padding: 0.2em 0.5em 0.6em;
      }
      ul[data-fit='4'] .verdict-line,
      ul[data-fit='5'] .verdict-line,
      ul[data-fit='6'] .verdict-line {
        font-size: min(0.85em, 1.6vw);
      }
      ul[data-fit='4'] app-answer-mark,
      ul[data-fit='5'] app-answer-mark,
      ul[data-fit='6'] app-answer-mark {
        font-size: 0.8em;
      }
      ul[data-fit='5'] li {
        font-size: 0.9em;
      }
      ul[data-fit='6'] li {
        font-size: 0.8em;
      }
      .short {
        --size: 6vh;
      }
      .short.rows-3 {
        --size: 4vh;
      }
      .long {
        --size: 3vh;
      }
      .medium {
        --size: 4.2vh;
      }
      .medium.rows-3 {
        --size: 3.2vh;
      }
    }
  `,
})
export class ChoiceBoard {
  readonly definition = input.required<Block>();
  readonly typeId = input.required<string>();
  /** Set once the question is closed, and so are the counts. */
  readonly solution = input<Block>();
  readonly counts = input<Record<string, number>>();
  /** How many players answered. */
  readonly total = input(0);

  protected readonly optionKey = optionKey;
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  /** How many rows of two the options make, and how long the longest of them is. */
  protected readonly shape = computed(() => {
    const all = options(this.definition());
    const longest = Math.max(0, ...all.map((option) => option.text.length));
    const length =
      longest <= SHORT
        ? 'short'
        : longest <= MEDIUM
          ? 'medium'
          : longest <= LONG
            ? 'long'
            : 'longest';
    return `${length} rows-${Math.ceil(all.length / 2)}`;
  });
  /** What decides how high the options are, open and closed alike. */
  private readonly texts = computed(() =>
    options(this.definition())
      .map((option) => option.text)
      .join('\n'),
  );

  constructor() {
    const language = inject(TranslateService).currentLang;
    const fit = () => this.fit();
    // Not for the solution or the counts: their room is there already, and no box moves.
    afterRenderEffect(() => {
      this.texts();
      this.typeId();
      language();
      fit();
    });
    addEventListener('resize', fit);
    inject(DestroyRef).onDestroy(() => removeEventListener('resize', fit));
    // A font that arrives later changes what fits.
    void document.fonts?.ready.then(fit);
  }

  /** The first step at which the screen does not scroll. Only the styles of two columns use it. */
  private fit(): void {
    const list = this.list().nativeElement;
    const screen = list.closest('main');
    if (!screen) {
      return;
    }
    for (let step = 0; step <= STEPS; step++) {
      list.dataset['fit'] = String(step);
      if (screen.scrollHeight <= screen.clientHeight) {
        return;
      }
    }
    list.dataset['fit'] = String(USUAL);
  }

  protected readonly rows = computed(() => {
    const right = correct(this.solution());
    const counts = this.counts();
    return options(this.definition()).map((option) => {
      const count = counts ? (counts[option.id] ?? 0) : null;
      return {
        ...option,
        right: right ? right.includes(option.id) : null,
        count,
        share: count ? Math.min(100, (count / Math.max(count, this.total())) * 100) : 0,
      };
    });
  });
}
