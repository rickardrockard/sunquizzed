import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  afterRenderEffect,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AnswersComing } from '../game/answers-coming';
import { ClueStatus } from '../game/clue-status';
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
import { Worth } from '../game/design/worth';

/**
 * The player's open question. Everything that says how it goes is in the bar at the bottom, so that
 * nothing above it moves under a finger.
 */
@Component({
  selector: 'app-player-answering',
  imports: [
    Worth,
    AnswersComing,
    ClueStatus,
    LanguageChoice,
    ConnectionStatus,
    DesignSlot,
    Icon,
    Points,
    Steps,
    Timeline,
    Timer,
    TranslatePipe,
  ],
  template: `
    @let state = session.state()!;
    @let question = state.question!;
    @let reading = state.state === 'QUESTION_READING';
    <main class="phone player with-bar">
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
          <!-- There from the start as well. -->
          <app-worth [design]="question.design" [maxPoints]="question.maxPoints" />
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
          [design]="question.design"
          [answer]="chosen()"
          [locked]="locked()"
          [sent]="sender.sent()"
          (choose)="pick($event)"
          (button)="designButton.set($event)"
          (entered)="send()"
          [playback]="question.playback"
          [step]="question.step"
        />
        <!-- Keeps its room on a large screen, whatever it holds. -->
        <div class="under">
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
        </div>
        <!--
          Last, under the options: it takes no room from them and moves nothing. Not before they are
          there: they would push it away.
        -->
        @if (!reading) {
          <app-language-choice [docs]="false" />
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
              {{ (sender.sending() ? 'answer.sending' : button.key) | translate: button.params }}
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
    /*
     * A computer or a tablet: the question takes the height that is left (design-large.css). The
     * language button stands beside what is above the question, and leaves its row to it.
     */
    @media (min-width: 48rem) and (min-height: 32rem) {
      .top {
        padding-inline-end: 9rem;
      }
      app-language-choice {
        position: absolute;
        top: var(--space-4);
        right: var(--space-4);
      }
      /* Room for what comes and goes, so that the question keeps its size. */
      .under {
        min-height: 2rem;
      }
      .bar {
        justify-content: flex-end;
        min-height: 5.5rem;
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

  protected readonly chosen = computed(() => this.sender.answer() as DesignAnswer | null);
  private readonly ask = computed(() => this.session.state()!.question!.design.asks[0]);
  protected readonly many = computed(
    () => this.session.state()!.question!.design.asks.length === 1 && this.ask()?.pick === 'many',
  );
  /** From the design, when a press on an answer does not send it. */
  protected readonly designButton = signal<DesignButton | null>(null);
  /** The button that sends what has been chosen; null when a press on an answer sends it. */
  protected readonly submit = computed<{
    key: string;
    params: Record<string, number>;
    ready: boolean;
    describedBy?: string;
  } | null>(() => {
    if (this.session.state()!.state === 'QUESTION_READING') {
      return null;
    }
    const button = this.designButton();
    if (button) {
      return button;
    }
    if (!this.many()) {
      return null;
    }
    const count = (this.chosen()?.[this.ask().id] as string[] | undefined)?.length ?? 0;
    const key = count === 0 ? 'answer.send' : count === 1 ? 'answer.sendOne' : 'answer.sendMany';
    return { key, params: { count }, ready: count > 0, describedBy: 'choice-final' };
  });
  protected readonly locked = computed(() => this.sender.locked() || this.sender.paused());
  /** When the options came onto the screen, by `performance.now()`. */
  private shownAt: number | null = null;
  /** Whether the press now being made began too early; null between presses. */
  private early: boolean | null = null;
  /** The clue that was last shown. */
  private step: number | undefined;
  /** When the latest press that began too early did so. */
  private ignoredAt = -Infinity;
  constructor() {
    useMapTexts();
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
    if (!this.tooEarly()) {
      if (this.many()) {
        this.sender.choose(this.number(), answer);
      } else {
        this.sender.send(this.number(), answer);
      }
    }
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
    this.sender.sendChosen(this.number());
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
