import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { liveInput } from '../game/blocks/registry';
import { DesignAnswer, DesignSolution } from '../game/design/design';
import { DesignSlot } from '../game/design/design-slot';
import { Points } from '../game/format';
import { GameSession } from '../game/game-session';
import { Standings } from '../game/standings';
import { Steps } from '../game/steps';
import { Icon } from '../ui/icon';
import { AnswerSender } from './answer-sender';

const ICONS = {
  pending: 'clock',
  none: 'clock',
  right: 'check',
  partly: 'check',
  wrong: 'cross',
};

/** What a closed question gave this player. It stays while the leaderboard shows. */
@Component({
  selector: 'app-player-result',
  imports: [DesignSlot, Icon, NgComponentOutlet, Points, Standings, Steps, TranslatePipe],
  template: `
    @let state = session.state()!;
    <div class="stack tight">
      <div class="row spread small">
        <span class="strong verbatim">{{ state.me?.nickname }}</span>
        <span class="soft">{{
          'game.questionOf'
            | translate: { number: state.questionNumber, count: state.questionCount }
        }}</span>
      </div>
      <app-steps [current]="state.questionNumber" [count]="state.questionCount" [over]="true" />
    </div>
    <div class="stack center">
      <div
        class="verdict"
        [class.right]="verdict() === 'right'"
        [class.wrong]="verdict() === 'wrong'"
        [class.calm]="verdict() === 'partly'"
      >
        <app-icon [name]="icon()" />
      </div>
      <h1 tabindex="-1">{{ heading() | translate }}</h1>
      @if (parts(); as parts) {
        <p class="strong">{{ 'parts.tally' | translate: parts }}</p>
      }
      @if (state.result; as result) {
        <p>
          <span class="number gained">{{
            (result.points > 0 ? '+' : '') + (result.points | points)
          }}</span><br />
          <span class="soft">{{
            (verdict() === 'none'
              ? 'result.noAnswer'
              : result.points === 1
                ? 'result.forQuestionOne'
                : 'result.forQuestion'
            ) | translate
          }}</span>
        </p>
      }
    </div>
    @if (sender.missed()) {
      <p class="banner error" role="alert">
        <app-icon name="alert" /><span>{{ 'result.tooLate' | translate }}</span>
      </p>
    }
    @if (state.me; as me) {
      <dl class="facts">
        <!-- No place without points: everyone there would share it. -->
        @if (me.points > 0 && me.rank) {
          <div>
            <dt>{{ 'result.place' | translate: { count: state.playerCount } }}</dt>
            <dd class="number">{{ me.rank | points }}</dd>
          </div>
        }
        <div>
          <dt>{{ (me.points === 1 ? 'result.totalOne' : 'result.total') | translate }}</dt>
          <dd class="number">{{ me.points | points }}</dd>
        </div>
      </dl>
    }
    @if (state.question?.design; as design) {
      <app-design-slot
        [design]="design"
        [answer]="answered()"
        [solution]="solution()"
        [pending]="!state.result"
        [result]="state.result"
        [maxPoints]="state.result?.maxPoints ?? state.question!.maxPoints"
        [locked]="true"
        [sent]="true"
        [playback]="state.question!.playback"
      />
    }
    @if (correct(); as component) {
      <ng-container *ngComponentOutlet="component; inputs: inputs()" />
    }
    @if (state.leaderboard; as standings) {
      <section class="stack tight">
        <h2>{{ 'game.board' | translate }}</h2>
        <app-standings [standings]="standings" [own]="state.me?.nickname" />
      </section>
    }
    @if (!session.selfPaced) {
      <p class="end center soft small">
        {{
          (state.questionNumber === state.questionCount ? 'result.last' : 'result.next') | translate
        }}
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: var(--space-5);
    }
    /* Never more than part of the phone, so that the page stays easy to scroll past it. */
    app-standings {
      width: 100%;
      min-height: 9rem;
      max-height: min(18rem, 35dvh);
    }
    .gained {
      font-size: var(--text-hero);
      line-height: 1;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(7em, 100%), 1fr));
      gap: var(--space-3);
      margin: 0;
    }
    .facts > div {
      display: flex;
      flex-direction: column-reverse;
      justify-content: flex-end;
      padding: var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
      text-align: center;
    }
    dd {
      margin: 0;
      font-size: var(--text-title);
    }
    .end {
      margin-top: auto;
    }
  `,
})
export class PlayerResult {
  protected readonly session = inject(GameSession);
  protected readonly sender = inject(AnswerSender);

  protected readonly answered = computed(
    () => (this.session.state()!.answer ?? null) as DesignAnswer | null,
  );
  protected readonly solution = computed(
    () => this.session.state()!.solution as DesignSolution | undefined,
  );

  /** With several parts: how many were right, wrong and missed. */
  protected readonly parts = computed(() => {
    const { right, wrong, missed } = this.session.state()!.result ?? {};
    return (right ?? 0) + (wrong ?? 0) + (missed ?? 0) > 1 ? { right, wrong, missed } : null;
  });

  /** `pending` while the host has not judged the answer. */
  protected readonly verdict = computed(() => {
    const state = this.session.state()!;
    if (!state.result) {
      return 'pending';
    }
    if (state.answer === undefined) {
      return 'none';
    }
    const { share } = state.result;
    return share >= 1 ? 'right' : share > 0 ? 'partly' : 'wrong';
  });
  private readonly timed = computed(() => this.session.state()!.question?.timing !== 'none');
  /** Without a time limit there was no time to run out, and no clock is drawn. */
  protected readonly heading = computed(() =>
    this.verdict() === 'none' && !this.timed() ? 'result.noneNoLimit' : 'result.' + this.verdict(),
  );
  protected readonly icon = computed(() => {
    const icon = ICONS[this.verdict()];
    return icon === 'clock' && !this.timed() ? 'alert' : icon;
  });
  protected readonly correct = computed(() => {
    const block = liveInput(this.session.state()!.question?.input?.block ?? '');
    return block && (block.correctAlways || this.verdict() !== 'right') ? block.correct : null;
  });
  protected readonly inputs = computed(() => {
    const state = this.session.state()!;
    return {
      definition: state.question!.input!,
      typeId: state.question!.typeId,
      solution: state.solution,
      answer: state.answer,
    };
  });
}
