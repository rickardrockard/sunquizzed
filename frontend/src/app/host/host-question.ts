import { Component, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AnswersComing } from '../game/answers-coming';
import { ClueStatus } from '../game/clue-status';
import { DesignSolution, DesignCounts } from '../game/design/design';
import { DesignView } from '../game/design/design-view';
import { GameSession, moment } from '../game/game-session';
import { Timer } from '../game/timer';
import { QrCode } from './qr-code';
import { Worth } from '../game/design/worth';

/** A question on the host's screen, open or closed. */
@Component({
  selector: 'app-host-question',
  imports: [Worth, AnswersComing, ClueStatus, DesignView, QrCode, Timer, TranslatePipe],
  template: `
    @let state = session.state()!;
    @let question = state.question!;
    @let reading = state.state === 'QUESTION_READING';
    <div class="play" [class.typed]="typed()">
      <div class="asked">
        <!-- The design shows the words: this is where the focus goes with a new screen. -->
        <h1 class="visually-hidden" tabindex="-1">
          {{
            'game.questionOf'
              | translate: { number: state.questionNumber, count: state.questionCount }
          }}
        </h1>
        <!-- Above the question, where there is room for it: the side is full on a low screen. -->
        <app-worth [design]="question.design" [maxPoints]="question.maxPoints" [whole]="true" />
        <!-- Each question gets its own, so that nothing of the last one stays. -->
        @for (number of [state.questionNumber]; track number) {
          <app-design-view
            screen="stage"
            [design]="question.design"
            [solution]="solution()"
            [counts]="counts()"
            [given]="given()"
            [total]="state.answers?.received ?? 0"
            [playback]="question.playback"
            [step]="question.step"
            [autoplay]="byItself()"
          />
        }
      </div>
      <div class="side">
        <!-- Unseen but for while it runs: the number under it then keeps its place throughout. -->
        @if (question.timeLimitMillis; as limit) {
          <app-timer
            [class.unseen]="state.state !== 'QUESTION_OPEN'"
            [limit]="limit"
            [ring]="true"
          />
        }
        @if (reading) {
          <app-answers-coming [time]="question.readingTimeMillis!" />
        }
        @if (question.stepCount && (reading || state.state === 'QUESTION_OPEN')) {
          <app-clue-status
            class="clue"
            [step]="question.step!"
            [count]="question.stepCount"
            [points]="question.maxPoints"
          />
        }
        @if (state.answers; as answers) {
          <p role="status" [class.unseen]="reading">
            <span class="number count">{{
              'host.answeredOf'
                | translate: { received: answers.received, expected: answers.expected }
            }}</span>
            <br />{{ 'host.haveAnswered' | translate }}
          </p>
        }
        <!-- Their room is kept in every phase, so that nothing above moves. -->
        @if (question.timing === 'none') {
          <p class="note soft" [class.unseen]="state.state !== 'QUESTION_OPEN'">
            {{ 'host.waiting' | translate }}
          </p>
        } @else if (question.timing === 'limit') {
          <p class="note soft">{{ 'game.noSpeedBonus' | translate }}</p>
        }
      </div>
      <!-- By itself: in one column it comes last, so that its coming moves nothing above. -->
      @if (state.answers?.groups && state.state === 'QUESTION_OPEN' && !state.trial) {
        @let shown = onPhone() === state.questionNumber;
        <!-- An option: the answers are judged on this screen once the question is closed. -->
        <div class="judge">
          <button
            type="button"
            class="button quiet"
            [attr.aria-expanded]="shown"
            (click)="onPhone.set(shown ? null : state.questionNumber)"
          >
            {{ 'judging.phone' | translate }}
          </button>
          @if (shown) {
            <app-qr-code [text]="judgeUrl()" label="judging.qr" />
            <div class="how">
              <p class="words small soft">{{ 'judging.onPhone' | translate }}</p>
              <!-- A long address breaks before a slash, not inside a word. -->
              <!-- prettier-ignore -->
              <p class="small address">@for (part of judgeParts(); track $index) {<wbr />{{ part }}}</p>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    /* From the top, not in the middle: the question stays where it is when its options appear. */
    :host {
      display: flex;
      flex: 1 0 auto;
      flex-direction: column;
      margin-block: 1vh 0;
    }
    /* Read from across the room. */
    app-worth {
      font-size: var(--text-stage-body);
      text-align: center;
      --worth-justify: center;
    }
    .play {
      display: grid;
      grid-template-columns: minmax(0, 1fr) min(20vw, 22rem);
      grid-template-rows: auto 1fr;
      grid-template-areas:
        'asked side'
        'asked judge';
      flex: 1 0 auto;
      gap: 3vh 3vw;
    }
    /* Where something is typed, the code to judge with stands under the count, beside its text. */
    .typed {
      grid-template-columns: minmax(0, 1fr) min(24vw, 22rem);
    }
    /* A smaller clock, so that the code and the address stay above the language button. */
    .typed app-timer {
      --timer-size: clamp(6rem, min(16vw, 20vh), 20rem);
    }
    .asked {
      grid-area: asked;
      display: flex;
      flex-direction: column;
    }
    /* The design takes the height that is there, and sizes itself by it. */
    app-design-view {
      flex: 1 1 0;
      min-height: 18rem;
    }
    /* Over the room that the clock and the count keep: it must not make the screen higher. */
    .side {
      grid-area: side;
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 3vh;
      align-self: start;
      text-align: center;
    }
    .side app-answers-coming {
      position: absolute;
      inset: 0 0 auto;
    }
    .count {
      font-size: min(var(--text-stage-title), 9vw);
      line-height: var(--line-tight);
    }
    .note {
      font-size: 0.8em;
    }
    .judge {
      grid-area: judge;
      align-self: start;
      text-align: center;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      font-size: 0.8em;
    }
    .judge > button {
      flex-basis: 100%;
    }
    .judge app-qr-code {
      width: 6rem;
    }
    /* The words beside the code, and the address under both, where it has the whole width. */
    .how {
      display: contents;
    }
    .words {
      flex: 1 1 9rem;
      min-width: 0;
    }
    .address {
      flex-basis: 100%;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    /* One column: the time left and the number of answers come first, side by side. */
    @media (max-width: 50rem) {
      .play {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: none;
        grid-template-areas:
          'side'
          'asked'
          'judge';
        /* The rows would otherwise share the free height, and move when the options take it. */
        align-content: start;
      }
      app-design-view {
        flex: none;
        height: 70dvh;
      }
      .side {
        align-self: stretch;
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
      }
      /* A line of its own: beside the count it would be a narrow column. */
      .clue,
      .note {
        flex-basis: 100%;
      }
    }
  `,
})
export class HostQuestion {
  /** Where this page is reached from other devices. */
  readonly judgeAt = input.required<{ host: string; origin: string }>();
  readonly pin = input.required<string>();

  protected readonly session = inject(GameSession);
  /** The question whose code for judging on a phone the host has asked to see. */
  protected readonly onPhone = signal<number | null>(null);
  /**
   * Whether the sound of a design starts by itself: while the question is open, unless it was so
   * already when the page was loaded. A trial's screen is loaded with its first question under way.
   */
  protected readonly byItself = computed(() => {
    const state = this.session.state()!;
    return (
      (state.state === 'QUESTION_READING' || state.state === 'QUESTION_OPEN') &&
      state.question?.playback !== 'players' &&
      (!!state.trial || moment(state) !== this.session.found)
    );
  });
  /** Known from the question's start, so that the columns stay as they are. */
  protected readonly typed = computed(() =>
    this.question().design.asks.some((ask) => ask.do === 'type'),
  );
  protected readonly judgeUrl = computed(
    () => `${this.judgeAt().origin}/host/${this.pin()}/answers`,
  );
  /** The address as typed on a phone, in the pieces that stay whole. */
  protected readonly judgeParts = computed(() => [
    this.judgeAt().host,
    `/host/${this.pin()}`,
    '/answers',
  ]);

  private readonly question = computed(() => this.session.state()!.question!);
  protected readonly solution = computed(
    () => this.session.state()!.solution as DesignSolution | undefined,
  );
  protected readonly counts = computed(
    () => this.session.state()!.answers?.counts as DesignCounts | undefined,
  );
  protected readonly given = computed(() => this.session.state()!.answers?.given);
}
