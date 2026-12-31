import { Component, OnInit, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LoginLink } from '../account/login-link';
import { useAccountTexts } from '../account/texts';
import { LoadError } from '../api/load-error';
import { blocksOf } from '../game/design/parts';
import { ConnectionStatus } from '../game/connection-status';
import { GameSession } from '../game/game-session';
import { formatPin } from '../game/game-state';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { HostEntry } from './host-entry';
import { JudgingList } from './judging-list';
import { useHostTexts } from './texts';
import { Help } from '../help/help';

type View = 'notHost' | 'gone' | 'connecting' | 'judge' | 'nothing' | 'over';

/** The judging page of one game. */
@Component({
  selector: 'app-answers-game',
  imports: [
    Help,
    ConnectionStatus,
    Icon,
    JudgingList,
    LanguageChoice,
    LoadError,
    LoginLink,
    RouterLink,
    TranslatePipe,
  ],
  providers: [GameSession, HostEntry],
  template: `
    @if (view() === 'judge') {
      @let state = session.state()!;
      <main class="judge-answers">
        <app-judging-list [pin]="pin()">
          <div class="row spread small">
            <span class="soft">{{
              'game.questionOf'
                | translate: { number: state.questionNumber, count: state.questionCount }
            }}</span>
            <app-help class="push-end" topic="judging" />
            <app-language-choice [docs]="false" />
          </div>
          <h1 tabindex="-1">
            @for (text of asked(); track $index) {
              <span class="asked verbatim">{{ text }}</span>
            }
          </h1>
        </app-judging-list>
      </main>
    } @else {
      <main class="phone">
        <div class="row spread">
          <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
          <app-language-choice class="push-end" [docs]="false" />
        </div>
        <app-connection-status
          [lost]="session.status() === 'lost' && !session.ended() && view() !== 'over'"
          [detail]="session.state() ? 'lobby.lostHost' : 'lobby.lostConnecting'"
        />
        @if (view() !== 'notHost' || !entry.lookUpError()) {
          @let crowded = view() === 'connecting' && session.crowded();
          <div class="stack loose center middle">
            <div
              class="verdict"
              [class.calm]="view() !== 'notHost' && view() !== 'gone' && !crowded"
            >
              <app-icon
                [name]="view() === 'notHost' || view() === 'gone' || crowded ? 'alert' : 'clock'"
              />
            </div>
            <div class="stack tight" role="status">
              @switch (view()) {
                @case ('nothing') {
                  <h1 tabindex="-1">{{ 'judging.nothing.title' | translate }}</h1>
                  <p class="soft">{{ 'judging.nothing.text' | translate }}</p>
                }
                @case ('over') {
                  <h1 tabindex="-1">{{ 'judging.over.title' | translate }}</h1>
                  <p class="soft">{{ 'judging.over.text' | translate }}</p>
                }
                @case ('connecting') {
                  @if (crowded) {
                    <h1 tabindex="-1">{{ 'game.notConnected' | translate }}</h1>
                  } @else {
                    <h1 tabindex="-1">{{ 'host.connecting.title' | translate }}</h1>
                    <p class="soft">
                      {{ 'host.connecting.text' | translate: { pin: shownPin() } }}
                    </p>
                  }
                }
                @case ('gone') {
                  <h1 tabindex="-1">{{ 'host.gone.title' | translate }}</h1>
                  <p class="soft">{{ 'host.gone.text' | translate: { pin: shownPin() } }}</p>
                }
                @case ('notHost') {
                  <h1 tabindex="-1">{{ 'host.notHost.title' | translate }}</h1>
                  <p class="soft">{{ 'host.notHost.text' | translate: { pin: shownPin() } }}</p>
                }
              }
            </div>
          </div>
        }
        @if (view() === 'notHost') {
          @if (entry.lookUpError(); as error) {
            <app-load-error role="alert" [error]="error" (retry)="entry.lookUp()" />
          }
          @if (entry.needsLogin()) {
            <div class="stack tight center">
              <p class="soft">{{ 'myGames.loginToContinue' | translate }}</p>
              <a class="button primary wide big" [appLogin]="'/host/' + pin() + '/answers'">{{
                'account.logIn' | translate
              }}</a>
            </div>
          }
          <a class="button wide foot" routerLink="/">{{ 'player.gone.home' | translate }}</a>
        }
      </main>
    }
  `,
  styles: `
    h1 .asked {
      display: block;
    }
    :host {
      display: block;
    }
    /* As high as the window, with the answers scrolling above the button. */
    .judge-answers {
      display: flex;
      flex-direction: column;
      max-width: 30rem;
      height: 100dvh;
      margin: 0 auto;
      padding: var(--space-2) min(var(--space-3), 4vw);
    }
  `,
  host: { '(window:online)': 'entry.recover()' },
})
export class AnswersGame implements OnInit {
  readonly pin = input.required<string>();

  protected readonly session = inject(GameSession);
  protected readonly entry = inject(HostEntry);
  protected readonly shownPin = computed(() => formatPin(this.pin()));
  /** The words of the question, from the texts of its design. */
  protected readonly asked = computed(() =>
    blocksOf(this.session.state()!.question!.design).flatMap((block) =>
      block.block === 'text' && block.text ? [block.text] : [],
    ),
  );

  protected readonly view = computed<View>(() => {
    const state = this.session.state();
    if (state?.state === 'FINISHED') {
      return 'over';
    }
    if (this.session.ended()) {
      return 'gone';
    }
    if (!state) {
      return this.entry.hosting() ? 'connecting' : 'notHost';
    }
    return state.question && state.answers?.groups && state.state !== 'QUESTION_READING'
      ? 'judge'
      : 'nothing';
  });

  constructor() {
    useAccountTexts();
    useHostTexts();
  }

  ngOnInit(): void {
    this.entry.enter(this.pin());
  }
}
