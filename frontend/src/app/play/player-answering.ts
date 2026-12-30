import { NgComponentOutlet } from '@angular/common';
import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  DestroyRef,
  signal,
  afterRenderEffect,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnswersComing } from '../game/answers-coming';
import { mediaKind, mediaOf } from '../game/blocks/media';
import { QuestionHeading } from '../game/blocks/question-heading';
import { QuestionMedia } from '../game/blocks/question-media';
import { ClueStatus } from '../game/clue-status';
import { choiceSubmit } from '../game/blocks/choice-answer';
import { LiveInput, liveInput } from '../game/blocks/registry';
import { ConnectionStatus } from '../game/connection-status';
import type { DesignButton } from '../game/design/button';
import { DesignAnswer } from '../game/design/design';
import { DesignSlot } from '../game/design/design-slot';
import { Points } from '../game/format';
import { GameSession } from '../game/game-session';
import { GLANCE } from '../game/settle';
import { Steps } from '../game/steps';
import { Timeline } from '../game/timeline';
import { Timer } from '../game/timer';
import { Icon } from '../ui/icon';
import { keyDistance } from '../ui/scroll';
import { useMapTexts } from '../map/texts';
import { AnswerSender } from './answer-sender';
import { LanguageChoice } from '../ui/language-choice';

/**
 * The player's open question. Everything that says how it goes is in the bar at the bottom, so that
 * nothing above it moves under a finger. On a computer or a tablet, a picture or a video takes the
 * height that the question and the answers leave, see fit().
 */
@Component({
  selector: 'app-player-answering',
  imports: [
    AnswersComing,
    ClueStatus,
    LanguageChoice,
    ConnectionStatus,
    DesignSlot,
    Icon,
    NgComponentOutlet,
    Points,
    QuestionHeading,
    QuestionMedia,
    Steps,
    Timeline,
    Timer,
    TranslatePipe,
  ],
  template: `
    @let state = session.state()!;
    @let question = state.question!;
    @let reading = state.state === 'QUESTION_READING';
    <main class="phone player with-bar" [class.pictured]="pictured()">
      <div #scroll class="scroll">
        <div class="stack tight top">
          <div class="row spread small">
            <span class="strong verbatim">{{ state.me?.nickname }}</span>
            <span class="soft">{{
              (state.me?.points === 1 ? 'game.pointOne' : 'game.points')
                | translate: { points: (state.me?.points ?? 0 | points) }
            }}</span>
          </div>
          <app-steps [current]="state.questionNumber" [count]="state.questionCount" />
          <div class="row spread">
            <span class="small soft">{{
              'game.questionOf'
                | translate: { number: state.questionNumber, count: state.questionCount }
            }}</span>
            <!-- Their room is kept while there is no clock, so that nothing moves when it starts. -->
            @if (question.timeLimitMillis; as limit) {
              <app-timer [class.unseen]="reading" [limit]="limit" />
            } @else {
              <span class="small soft">{{ 'game.noTimeLimit' | translate }}</span>
            }
          </div>
          @if (question.timeLimitMillis; as limit) {
            <app-timeline [class.unseen]="reading" [limit]="limit" />
          }
          <!-- There from the start of the question: nothing moves when the options appear. -->
          @if (question.timing === 'limit') {
            <p class="small soft bonus">{{ 'game.noSpeedBonus' | translate }}</p>
          }
          <!-- From the start too: only its numbers change. -->
          @if (question.stepCount) {
            <app-clue-status
              class="clue"
              [step]="question.step!"
              [count]="question.stepCount"
              [points]="question.maxPoints"
            />
          }
        </div>
        @if (question.design; as design) {
          <h1 class="visually-hidden" tabindex="-1">
            {{
              'game.questionOf'
                | translate: { number: state.questionNumber, count: state.questionCount }
            }}
          </h1>
          @if (many()) {
            <p class="strong" id="choice-how">{{ 'answer.selectAll' | translate }}</p>
          }
          <app-design-slot
            [design]="design"
            [answer]="chosen()"
            [locked]="locked()"
            [sent]="sender.sent()"
            (choose)="pick($event)"
            (button)="designButton.set($event)"
            [playback]="question.playback"
            [step]="question.step"
          />
          @if (reading) {
            <app-answers-coming [time]="question.readingTimeMillis!" />
          } @else if (!sender.sent()) {
            <p class="center soft small" id="choice-final">
              {{
                (submit()?.ready === false && many() ? 'answer.pickFirst' : 'answer.final')
                  | translate
              }}
            </p>
          }
        } @else {
          <app-question-heading class="question" [content]="question.content!" />
          <app-question-media [content]="question.content!" />
          <div class="answers">
            @if (reading) {
              <app-answers-coming [time]="question.readingTimeMillis!" />
            } @else if (block(); as block) {
              <ng-container *ngComponentOutlet="block.answer; inputs: inputs()" />
            } @else {
              <p class="banner">
                <app-icon name="alert" /><span>{{ 'answer.cannot' | translate }}</span>
              </p>
            }
          </div>
        }
        <!--
          Last, under the options: it takes no room from them and moves nothing. Not before they are
          there: they would push it away.
        -->
        @if (!reading) {
          <app-language-choice />
        }
      </div>
      <div class="bar">
        <app-connection-status [lost]="session.status() === 'lost'" detail="lobby.lostPlayer" />
        <div role="status">
          @if (sender.sent()) {
            <p class="banner good">
              <app-icon name="check" />
              <span>
                <strong>{{ 'answer.arrived' | translate }}</strong>
                {{ 'answer.wait' | translate }}
              </span>
            </p>
          } @else if (sender.retrying()) {
            <p class="banner">
              <app-icon name="offline" /><span>{{ 'answer.retrying' | translate }}</span>
            </p>
          } @else if (sender.sending() && !submit()) {
            <p class="center soft">{{ 'answer.sending' | translate }}</p>
          }
        </div>
        @if (sender.problem(); as problem) {
          <p class="banner error" role="alert">
            <app-icon name="alert" /><span>{{ problem.key | translate }}</span>
          </p>
        }
        <!-- Without a clock only the player can bring the next clue. -->
        @if (
          session.selfPaced && question.timing === 'none' && question.stepCount && !sender.sent()
        ) {
          <button
            type="button"
            class="button wide"
            [attr.aria-disabled]="question.step! >= question.stepCount || locked()"
            (click)="nextClue()"
          >
            {{ 'share.clue' | translate }}
          </button>
        }
        @if (submit(); as button) {
          @if (!sender.sent() && !sender.retrying()) {
            <button
              type="button"
              class="button primary wide big"
              [attr.aria-describedby]="button.describedBy"
              [attr.aria-disabled]="!button.ready || locked()"
              (click)="send()"
            >
              {{
                (sender.sending() ? 'answer.sending' : button.key)
                  | translate: button.params ?? { count: button.count }
              }}
            </button>
          }
        }
      </div>
    </main>
  `,
  styles: `
    :host {
      display: block;
    }
    /* Room for the words with large text on a narrow screen. */
    .bar .banner {
      gap: min(var(--space-3), 3vw);
      padding-inline: min(var(--space-4), 4vw);
    }
    /* Low enough that the answers under it are in reach. */
    app-question-media {
      --media-height: 22dvh;
    }
    /* With height to spare, the button goes below a video, which may then be as wide as the column. */
    @media (min-width: 48rem) and (min-height: 60rem) {
      .pictured app-question-media:has(video):not(.several) {
        --media-beside: 0px;
        --media-direction: column;
        --media-height: max(22dvh, var(--media-room, 40dvh) - 4.5rem);
      }
    }
    /* A low, wide window, as a small phone held sideways: the options come into view. */
    @media (max-height: 30em) and (min-width: 30em) {
      .phone.with-bar > .scroll {
        gap: var(--space-3);
        padding-block: var(--space-2);
      }
      .top {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        column-gap: var(--space-6);
      }
      .top > .row {
        flex: 1 1 auto;
      }
      .clue {
        flex-basis: 100%;
      }
      /* "Question 1 of 8" says the same. */
      app-steps {
        display: none;
      }
      app-timeline,
      .bonus {
        flex-basis: 100%;
      }
      .bar .button.big {
        min-height: var(--size-target);
      }
    }
    /*
     * A computer or a tablet, as in styles.css: a picture or a video takes the height that is left,
     * a picture no more than its own size. The language button stands beside what is above the
     * question, and leaves its row to the picture.
     */
    @media (min-width: 48rem) and (min-height: 32rem) {
      .pictured > .scroll {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 9rem;
        grid-auto-rows: max-content;
        align-content: start;
        gap: var(--space-4);
      }
      .pictured > .scroll > * {
        grid-column: 1 / -1;
      }
      .pictured > .scroll > .top {
        grid-area: 1 / 1;
      }
      .pictured > .scroll > app-language-choice {
        grid-area: 1 / 2;
        justify-self: end;
      }
      .pictured app-question-media {
        --media-height: max(22dvh, var(--media-room, 40dvh));
        --media-enlarge: 0px;
        --media-fill: 1;
        --media-floor: 22dvh;
      }
      /* The button stays beside a video. */
      .pictured app-question-media {
        --media-beside: 15rem;
      }
      /* Some room before the options are there, so that the picture stays as it is for a few. */
      .pictured .answers {
        min-height: 12rem;
      }
      /* Its room is there before there is anything in it: nothing moves when an answer is in. */
      .pictured > .bar {
        justify-content: flex-end;
        min-height: 5.5rem;
      }
      /*
       * Several files stand side by side and use the width of the window. All else stays in the
       * column that it would have had, in the middle.
       */
      .phone.player.with-bar.pictured:has(app-question-media.several) {
        max-width: none;
      }
      .pictured:has(app-question-media.several) > .scroll {
        grid-template-columns: minmax(0, 1fr) minmax(0, 52rem) 9rem minmax(0, 1fr);
      }
      .pictured:has(app-question-media.several) > .scroll > * {
        grid-column: 2 / 4;
      }
      .pictured:has(app-question-media.several) > .scroll > .top {
        grid-column: 2;
      }
      .pictured:has(app-question-media.several) > .scroll > app-language-choice {
        grid-column: 3;
      }
      .pictured:has(app-question-media.several) > .scroll > app-question-media {
        grid-column: 1 / -1;
      }
      .pictured:has(app-question-media.several) > .bar {
        align-self: center;
        width: min(100%, 64rem);
      }
    }
  `,
  host: {
    '(document:keydown)': 'keyDown($event)',
    '(document:pointerdown)': 'pressBegins()',
    // After the button's own listener: the press is over. A scroll ends one without a click.
    '(document:click)': 'pressOver()',
    '(document:pointercancel)': 'pressOver()',
  },
})
export class PlayerAnswering {
  /** The number of the question on this screen: what is pressed here answers that one. */
  readonly number = input.required<number>();

  protected readonly session = inject(GameSession);
  protected readonly sender = inject(AnswerSender);
  private readonly scroll = viewChild.required<ElementRef<HTMLElement>>('scroll');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Missing while the question is shown alone. */
  private readonly definition = computed(() => this.session.state()!.question!.input);
  protected readonly block = computed(() => liveInput(this.definition()?.block ?? ''));
  protected readonly chosen = computed(() => this.sender.answer() as DesignAnswer | null);
  private readonly ask = computed(() => this.session.state()!.question!.design?.asks[0]);
  protected readonly many = computed(
    () => this.session.state()!.question!.design?.asks.length === 1 && this.ask()?.pick === 'many',
  );
  /** From the design, when a press on an answer does not send it. */
  protected readonly designButton = signal<DesignButton | null>(null);
  protected readonly submit = computed<
    (NonNullable<ReturnType<LiveInput['submit']>> & { params?: Record<string, number> }) | null
  >(() => {
    const ask = this.ask();
    if (!ask) {
      return this.block()?.submit(this.definition()!, this.sender.answer()) ?? null;
    }
    if (this.session.state()!.state === 'QUESTION_READING') {
      return null;
    }
    const button = this.designButton();
    if (button) {
      return { ...button, count: button.params['count'] };
    }
    // The same button as for choices, once the answers are there.
    return this.many()
      ? choiceSubmit(
          { block: 'choice', multiple: true },
          { selected: this.chosen()?.[ask.id] ?? [] },
        )
      : null;
  });
  protected readonly locked = computed(() => this.sender.locked() || this.sender.paused());
  /** A picture or a video is on this screen: known from the start of the question. */
  protected readonly pictured = computed(
    () =>
      !!this.session.state()!.question!.content?.some((block) => {
        const kind = block.block === 'media' ? mediaKind(mediaOf(block)?.file ?? '') : null;
        return kind === 'image' || kind === 'video';
      }),
  );
  /** What decides how high all but the picture is. Not what has been chosen or sent. */
  private readonly asked = computed(() => {
    const question = this.session.state()!.question!;
    return JSON.stringify([question.content, question.input, question.design]);
  });
  /** When the options came onto the screen, by `performance.now()`. */
  private shownAt: number | null = null;
  /** Whether the press now being made began too early; null between presses. */
  private early: boolean | null = null;
  /** The clue that was last shown. */
  private step: number | undefined;
  /** When the latest press that began too early did so. */
  private ignoredAt = -Infinity;
  private readonly choose = (answer: unknown) => {
    if (this.block()?.typed || !this.tooEarly()) {
      this.sender.choose(this.number(), answer);
    }
  };
  private readonly answerWith = (answer: unknown) => {
    if (!this.tooEarly()) {
      this.sender.send(this.number(), answer);
      if (this.block()?.typed && this.sender.locked()) {
        this.leaveField();
      }
    }
  };
  protected readonly inputs = computed(() => ({
    definition: this.definition(),
    typeId: this.session.state()!.question!.typeId,
    locked: this.locked(),
    sent: this.sender.sent(),
    answer: this.sender.answer(),
    choose: this.choose,
    send: this.answerWith,
  }));

  constructor() {
    useMapTexts();
    const language = inject(TranslateService).currentLang;
    const fit = () => this.fit();
    // Not after a press: the picture must not change size under a finger.
    afterRenderEffect(() => {
      this.asked();
      language();
      fit();
    });
    // Not for an on-screen keyboard, which also makes the window lower.
    const resized = () => {
      if (!document.activeElement?.matches('input')) {
        fit();
      }
    };
    addEventListener('resize', resized);
    inject(DestroyRef).onDestroy(() => removeEventListener('resize', resized));
    // A font that arrives later changes what fits.
    void document.fonts?.ready.then(fit);
    afterRenderEffect(() => {
      const state = this.session.state();
      if (state?.state !== 'QUESTION_READING') {
        this.shownAt ??= performance.now();
      }
      // A clue that arrives may move an answer: a press just then was not meant for it.
      const step = state?.question?.step;
      if (this.step !== undefined && step !== this.step) {
        this.shownAt = performance.now();
      }
      this.step = step;
    });
  }

  /**
   * How high the picture or the video may be for the answers to be in view below it. Only the
   * styles of a wide window use it.
   */
  private fit(): void {
    const scroll = this.scroll().nativeElement;
    const media = scroll.querySelector<HTMLElement>('app-question-media');
    const answers = scroll.querySelector<HTMLElement>('.answers');
    if (!media || !answers || !this.pictured()) {
      return;
    }
    const used =
      answers.getBoundingClientRect().bottom -
      scroll.getBoundingClientRect().top +
      scroll.scrollTop +
      parseFloat(getComputedStyle(scroll).paddingBottom);
    const room = scroll.clientHeight - used + media.offsetHeight;
    media.style.setProperty('--media-room', `${Math.floor(room)}px`);
  }

  protected nextClue(): void {
    const { step, stepCount } = this.session.state()!.question!;
    if (step! < stepCount! && !this.locked() && !this.tooEarly()) {
      this.session.nextClue();
    }
  }

  protected pick(answer: DesignAnswer): void {
    // With a button, all can be changed until it is pressed.
    const button = this.designButton();
    if (button) {
      this.sender.choose(this.number(), answer, button.draft);
      return;
    }
    (this.many() ? this.choose : this.answerWith)(answer);
  }

  protected send(): void {
    // Asked again here: a quick press can come before the button shows what was just chosen.
    const button = this.submit();
    if (!button?.ready || this.sender.paused() || this.tooEarly()) {
      return;
    }
    if (this.designButton()?.press() === false) {
      return;
    }
    if (button.answer === undefined) {
      this.sender.sendChosen(this.number());
    } else {
      this.sender.send(this.number(), button.answer);
    }
    // The button goes once the answer is in: the focus must not go with it.
    this.leaveField();
  }

  /** On to the heading, which also puts an on-screen keyboard away. */
  private leaveField(): void {
    this.host.nativeElement.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }

  protected pressBegins(): void {
    this.early = this.beginsTooEarly();
  }

  protected pressOver(): void {
    this.early = null;
  }

  protected keyDown(event: KeyboardEvent): void {
    // What is typed in a field presses nothing.
    if ((event.target as Element).matches('input, textarea')) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      // A held key presses once, where it went down.
      if (!event.repeat) {
        this.pressBegins();
      } else if ((event.target as Element).closest('button')) {
        event.preventDefault();
      }
    }
    this.scrollByKey(event);
  }

  /** A click without a beginning of its own, as some assistive tools make, begins now. */
  private tooEarly(): boolean {
    return this.early ?? this.beginsTooEarly();
  }

  /**
   * Whether a press that begins now is one that was not meant for an option: before they have been
   * there for a moment, or so soon after such a press that the finger is drumming. Such a press
   * counts, wherever it lands.
   */
  private beginsTooEarly(): boolean {
    const now = performance.now();
    const early =
      this.shownAt === null || now - this.shownAt < GLANCE || now - this.ignoredAt < GLANCE;
    if (early) {
      this.ignoredAt = now;
    }
    return early;
  }

  /** With nothing focused, the keys scroll the question, as they would scroll a page. */
  private scrollByKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (target !== document.body && target !== document.documentElement) {
      return;
    }
    const scroller = this.scroll().nativeElement;
    const top = keyDistance(event, scroller);
    if (top !== null) {
      event.preventDefault();
      scroller.scrollBy({ top });
    }
  }
}
