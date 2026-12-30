import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AnswersComing } from '../game/answers-coming';
import { liveBoard } from '../game/blocks/boards';
import { mediaKind, mediaOf } from '../game/blocks/media';
import { QuestionHeading } from '../game/blocks/question-heading';
import { QuestionMedia } from '../game/blocks/question-media';
import { ClueStatus } from '../game/clue-status';
import { DesignSolution, DesignCounts } from '../game/design/design';
import { DesignView } from '../game/design/design-view';
import { GameSession, moment } from '../game/game-session';
import { waitingAnswers } from '../game/game-state';
import { Timer } from '../game/timer';
import { QrCode } from './qr-code';

/** From how much text on the screen it is set smaller, so that it still fits. */
const DENSE = 220;
/** From how long a question alone it is set smaller. */
const LONG = 125;

/** A question on the host's screen, open or closed. */
@Component({
  selector: 'app-host-question',
  imports: [
    AnswersComing,
    ClueStatus,
    DesignView,
    NgComponentOutlet,
    QrCode,
    QuestionHeading,
    QuestionMedia,
    Timer,
    TranslatePipe,
  ],
  template: `
    @let state = session.state()!;
    @let question = state.question!;
    @let reading = state.state === 'QUESTION_READING';
    <div
      class="play"
      [class.designed]="question.design"
      [class.crowded]="crowded()"
      [class.pictured]="pictured()"
    >
      <div class="asked">
        @if (question.design; as design) {
          <!-- Each question gets its own, so that nothing of the last one stays. -->
          @for (number of [state.questionNumber]; track 'design ' + number) {
            <app-design-view
              screen="stage"
              [design]="design"
              [solution]="solution()"
              [counts]="counts()"
              [given]="given()"
              [total]="state.answers?.received ?? 0"
              [playback]="question.playback"
              [step]="question.step"
              [autoplay]="byItself()"
            />
          }
        } @else {
          <app-question-heading [class.dense]="longQuestion()" [content]="question.content!" />
          <!-- Each question gets files of its own: nothing of the last one goes on. -->
          @for (number of [state.questionNumber]; track 'question ' + number) {
            <app-question-media
              [content]="question.content!"
              [elsewhere]="question.playback === 'players'"
              [autoplay]="state.state === 'QUESTION_READING' || state.state === 'QUESTION_OPEN'"
              [prominent]="true"
            />
          }
          <div class="answers">
            @if (reading) {
              <app-answers-coming [time]="question.readingTimeMillis!" />
            } @else if (board(); as component) {
              <ng-container *ngComponentOutlet="component; inputs: inputs()" />
            } @else {
              <p class="soft">{{ 'game.partMissing' | translate }}</p>
            }
            <!-- Under the question, where there is room; nothing is pressed here or below it. -->
            @if (state.answers?.groups && state.state === 'QUESTION_OPEN' && !state.trial) {
              <div class="judge">
                <app-qr-code [text]="judgeUrl()" label="judging.qr" />
                <div class="how">
                  <p class="strong" role="status">
                    {{
                      (waiting() === 1
                        ? 'judging.oneWaits'
                        : waiting()
                          ? 'judging.waits'
                          : 'judging.noneWaits'
                      ) | translate: { count: waiting() }
                    }}
                  </p>
                  <p class="small soft">{{ 'judging.onPhone' | translate }}</p>
                  <p class="small">{{ shownJudgeAddress() }}</p>
                </div>
              </div>
            }
          </div>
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
        @if (reading && question.design) {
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
    </div>
  `,
  styles: `
    .judge {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-4);
    }
    .judge app-qr-code {
      width: clamp(7rem, 22vh, 11rem);
    }
    .how {
      flex: 1 1 14rem;
      min-width: 0;
    }
    /*
     * From the top, not in the middle: the question stays where it is when its options appear
     * below it.
     */
    :host {
      display: flex;
      flex: 1 0 auto;
      flex-direction: column;
      margin-block: 1vh 0;
    }
    .play {
      display: grid;
      grid-template-columns: minmax(0, 1fr) min(20vw, 22rem);
      flex: 1 0 auto;
      gap: 3vw;
    }
    .asked {
      display: flex;
      flex-direction: column;
      gap: 3vh;
    }
    /* The design takes the height that is there, and sizes itself by it. */
    app-design-view {
      flex: 1 1 0;
      min-height: 18rem;
    }
    /* Over the room that the clock and the count keep: it must not make the screen higher. */
    .designed .side {
      position: relative;
    }
    .designed app-answers-coming {
      position: absolute;
      inset: 0 0 auto;
    }
    .side {
      display: flex;
      flex-direction: column;
      gap: 3vh;
      align-self: start;
      text-align: center;
    }
    .count {
      font-size: min(var(--text-stage-title), 9vw);
      line-height: var(--line-tight);
    }
    .note {
      font-size: 0.8em;
    }
    /*
     * By the window alone, so that it does not change as the options appear, and less of a low one:
     * the options and all that is under the file keep their room.
     */
    app-question-media {
      --media-height: clamp(7rem, 100vh - 30rem, 32vh);
    }
    .crowded .asked {
      gap: 2vh;
      font-size: 0.82em;
    }
    .crowded app-question-media {
      --media-height: clamp(6rem, 100vh - 33rem, 24vh);
    }
    /* With a file above it, the code to judge with gives up some of its room. */
    app-question-media:not(:empty) ~ .answers .judge app-qr-code {
      width: 5.5rem;
    }
    .answers {
      display: flex;
      flex: 1 0 auto;
      flex-direction: column;
      gap: inherit;
    }
    /*
     * Where there is room for two columns, a picture or a video takes the height that the question
     * and the answers leave, a picture no more than its own size, and the options are no higher
     * than their text. The answers have some
     * room also before they are there, so that the picture stays as it is when a few options come.
     */
    @media (min-width: 50.01rem) and (min-height: 32rem) {
      .pictured .asked {
        gap: 2vh;
      }
      .pictured app-question-media {
        flex: 1 1 0;
        justify-content: center;
        /*
         * No less than this: the options are set smaller first. A low window, or large text, has
         * less to give.
         */
        min-height: max(7rem, min(34vh, 100vh - 30rem));
        container-type: size;
        --media-height: 100cqh;
        --media-enlarge: 0px;
        --media-fill: 1;
        /* The button stays beside a video. */
        --media-beside: 15rem;
      }
      /* Six pairs take more height than options do, and must be read across the room. */
      .pictured:has(app-pairing-board) app-question-media {
        min-height: max(7rem, min(20vh, 100vh - 30rem));
      }
      .pictured .answers {
        flex: none;
        gap: 1.5vh;
        min-height: 6.6em;
        --board-grow: 0;
        --option-height: 0;
        --option-padding: 0.35em 0.75em 0.6em;
        --mark-size: 0.8em;
        --verdict-display: flex;
      }
    }
    /* One column: the time left and the number of answers come first, side by side. */
    @media (max-width: 50rem) {
      .play {
        grid-template-columns: minmax(0, 1fr);
        /* The rows would otherwise share the free height, and move when the options take it. */
        align-content: start;
      }
      app-design-view {
        flex: none;
        height: 70dvh;
      }
      .designed app-answers-coming {
        position: static;
        flex-basis: 100%;
      }
      .side {
        align-self: stretch;
        order: -1;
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
  protected readonly judgeUrl = computed(
    () => `${this.judgeAt().origin}/host/${this.pin()}/answers`,
  );
  /** As typed on a phone. */
  protected readonly shownJudgeAddress = computed(
    () => `${this.judgeAt().host}/host/${this.pin()}/answers`,
  );
  protected readonly waiting = computed(() => waitingAnswers(this.session.state()!));

  private readonly question = computed(() => this.session.state()!.question!);
  protected readonly solution = computed(
    () => this.session.state()!.solution as DesignSolution | undefined,
  );
  protected readonly counts = computed(
    () => this.session.state()!.answers?.counts as DesignCounts | undefined,
  );
  protected readonly given = computed(() => this.session.state()!.answers?.given);
  protected readonly board = computed(() => liveBoard(this.question().input?.block ?? ''));
  protected readonly inputs = computed(() => {
    const state = this.session.state()!;
    return {
      definition: this.question().input!,
      typeId: this.question().typeId!,
      solution: state.solution,
      counts: state.answers?.counts,
      total: state.answers?.received ?? 0,
    };
  });
  /** The words of the question: a file's name takes no room on the screen. */
  private readonly words = computed(() =>
    (this.question().content ?? []).filter((block) => block.block !== 'media'),
  );
  /** A picture or a video is on this screen: known from the start of the question. */
  protected readonly pictured = computed(
    () =>
      !!this.question().content?.some((block) => {
        const kind = block.block === 'media' ? mediaKind(mediaOf(block)?.file ?? '') : null;
        return kind === 'image' || (kind === 'video' && this.question().playback !== 'players');
      }),
  );
  /** By the question alone: its size must not change when the options appear. */
  protected readonly longQuestion = computed(() => JSON.stringify(this.words()).length > LONG);
  protected readonly crowded = computed(
    () =>
      JSON.stringify([this.words(), this.question().input], (key, value) =>
        // Long ids, as pairs have, are not on the screen.
        key === 'id' && value.length > 8 ? undefined : value,
      ).length >
      DENSE + 120,
  );
}
