import { FETCH_DESIGN_VIEW } from '../game/design/design-slot';
import {
  Component,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ConnectionStatus } from '../game/connection-status';
import { GameSession } from '../game/game-session';
import { formatPin, hasClosed } from '../game/game-state';
import { GameTokens } from '../game/game-tokens';
import { Points } from '../game/format';
import { Icon } from '../ui/icon';
import { AnswerSender } from './answer-sender';
import { JoinForm, Joined } from './join-form';
import { PlayerAnswering } from './player-answering';
import { PlayerFinal } from './player-final';
import { PlayerResult } from './player-result';
import { LanguageChoice } from '../ui/language-choice';

/** What a player in a game sees. */
type View =
  'form' | 'connecting' | 'lobby' | 'late' | 'answer' | 'result' | 'finished' | 'removed' | 'gone';

const ICONS: Partial<Record<View, string>> = {
  connecting: 'clock',
  lobby: 'check',
  late: 'clock',
  removed: 'people',
  gone: 'alert',
};

/** The phone of one player, from joining to the end of one game. */
@Component({
  selector: 'app-player',
  imports: [
    LanguageChoice,
    ConnectionStatus,
    Icon,
    JoinForm,
    PlayerAnswering,
    PlayerFinal,
    PlayerResult,
    Points,
    RouterLink,
    TranslatePipe,
  ],
  providers: [GameSession, AnswerSender],
  template: `
    @if (view() === 'answer') {
      <!-- A question of its own each time: nothing scrolled or focused carries over. -->
      @for (number of [session.state()!.questionNumber]; track 'question ' + number) {
        <app-player-answering [number]="number" />
      }
    } @else {
      <main class="phone player">
        @switch (view()) {
          @case ('form') {
            <div class="row spread">
              <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
              <app-language-choice class="push-end" />
            </div>
            <div class="stack tight">
              <h1 tabindex="-1">{{ 'join.title' | translate }}</h1>
              <p class="soft">{{ 'join.intro' | translate }}</p>
            </div>
            @if (earlierOver()) {
              <p class="banner" role="status">
                <app-icon name="alert" /><span>{{ 'join.earlierOver' | translate }}</span>
              </p>
            }
            <app-join-form [pin]="pin()" (joined)="joined($event)" (alreadyIn)="resume($event)" />
          }
          @case ('result') {
            <app-language-choice />
            <app-connection-status [lost]="lost()" detail="lobby.lostPlayer" />
            <app-player-result />
          }
          @case ('finished') {
            <app-language-choice />
            <app-player-final />
            @if (!session.state()!.trial) {
              <a class="button wide foot" routerLink="/play">{{ 'final.join' | translate }}</a>
            }
          }
          @default {
            @if (me(); as me) {
              <app-language-choice />
              <div class="row spread small">
                <span class="strong verbatim">{{ me.nickname }}</span>
                <span class="soft">
                  @if (view() === 'late') {
                    {{
                      (me.points === 1 ? 'game.pointOne' : 'game.points')
                        | translate: { points: (me.points | points) }
                    }}
                  } @else {
                    {{ 'game.pin' | translate: { pin: shownPin() } }}
                  }
                </span>
              </div>
            } @else {
              <div class="row spread">
                <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
                <app-language-choice class="push-end" />
              </div>
            }
            <app-connection-status
              [lost]="lost()"
              [detail]="session.state() ? 'lobby.lostPlayer' : 'lobby.lostConnecting'"
            />
            <div class="stack loose center middle">
              <div class="verdict" [class.calm]="view() !== 'removed' && view() !== 'gone'">
                <app-icon [name]="crowded() ? 'alert' : icon()" />
              </div>
              <div class="stack tight" role="status">
                @if (crowded()) {
                  <!-- What to do is said by the connection's message. -->
                  <h1 tabindex="-1">{{ 'game.notConnected' | translate }}</h1>
                } @else {
                  <h1 tabindex="-1">{{ 'player.' + view() + '.title' | translate }}</h1>
                  <p class="soft">{{ 'player.' + view() + '.text' | translate }}</p>
                }
              </div>
            </div>
            @switch (view()) {
              @case ('removed') {
                <button type="button" class="button primary wide big foot" (click)="joinAgain()">
                  {{ 'player.removed.again' | translate }}
                </button>
              }
              @case ('gone') {
                @if (!session.state()?.trial) {
                  <a class="button primary wide big foot" routerLink="/">{{
                    'player.gone.home' | translate
                  }}</a>
                }
              }
              @case ('late') {
                <p class="foot center soft small">{{ 'player.late.note' | translate }}</p>
              }
              @case ('lobby') {
                <p class="foot center soft small">
                  {{
                    (session.state()!.playerCount === 1 ? 'lobby.onePlayer' : 'lobby.playerCount')
                      | translate: { count: session.state()!.playerCount }
                  }}
                </p>
              }
            }
          }
        }
      </main>
    }
  `,
  host: { '(window:storage)': 'adopt()' },
})
export class Player implements OnInit {
  /** From the address; empty at `/play`. */
  readonly pin = input.required<string>();

  protected readonly session = inject(GameSession);
  private readonly tokens = inject(GameTokens);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** Whether this browser takes part in the game of this PIN. */
  private readonly following = signal(false);

  protected readonly view = computed<View>(() => {
    const ended = this.session.ended();
    const state = this.session.state();
    // The final screen stays when the server removes the game.
    if (this.following() && ended !== 'player_removed' && state?.state === 'FINISHED') {
      return 'finished';
    }
    // A token refused before anything came was left from a game that is over.
    if (!this.following() || (ended === 'game_not_found' && !state)) {
      return 'form';
    }
    if (ended) {
      return ended === 'player_removed' ? 'removed' : 'gone';
    }
    if (!state) {
      return 'connecting';
    }
    if (state.state === 'LOBBY') {
      return 'lobby';
    }
    if (state.playing === false) {
      return 'late';
    }
    return hasClosed(state) ? 'result' : 'answer';
  });
  protected readonly lost = computed(
    () => this.session.status() === 'lost' && !this.session.ended(),
  );
  /** Refused before anything came: there is nothing of the game to show. */
  protected readonly crowded = computed(
    () => this.view() === 'connecting' && this.session.crowded(),
  );
  protected readonly icon = computed(() => ICONS[this.view()] ?? '');
  protected readonly earlierOver = computed(
    () => this.following() && this.session.ended() === 'game_not_found' && !this.session.state(),
  );
  protected readonly me = computed(() =>
    this.view() === 'removed' || this.view() === 'gone' ? undefined : this.session.state()?.me,
  );
  protected readonly shownPin = computed(() => formatPin(this.pin()));

  constructor() {
    const sender = inject(AnswerSender);
    effect(() => sender.game(this.pin()));
    // Too large for the first download, and fetched as soon as the page is there: a question never
    // waits for it. A fetch that failed is tried again in the lobby; else the question says so.
    const fetchDesignView = inject(FETCH_DESIGN_VIEW);
    const fetch = () => void fetchDesignView().catch(() => undefined);
    fetch();
    const waiting = computed(() => this.view() === 'lobby');
    effect(() => {
      if (waiting()) {
        fetch();
      }
    });
    // What was pressed or read is gone when the view or the question changes: on to the new
    // heading.
    const screen = computed(() => {
      const view = this.view();
      const question = view === 'answer' || view === 'result';
      return question ? `${view} ${this.session.state()!.questionNumber}` : view;
    });
    let last: string | null = null;
    effect(() => {
      const current = screen();
      const moved = last !== null && last !== current;
      last = current;
      // A frame of a trial must not take the focus from the one that is being used.
      const framed = untracked(() => this.session.state()?.trial && !document.hasFocus());
      if (moved && !framed) {
        untracked(() =>
          // Without scrolling: a long question would push the time left out of sight.
          afterNextRender(
            () =>
              this.host.nativeElement
                .querySelector<HTMLElement>('h1')
                ?.focus({ preventScroll: true }),
            { injector: this.injector },
          ),
        );
      }
    });
  }

  ngOnInit(): void {
    this.adopt();
  }

  /** Takes part if this browser already has joined: before a reload, or in another tab. */
  protected adopt(): void {
    const out = ['form', 'removed', 'gone'].includes(this.view());
    if (!out || !this.pin()) {
      return;
    }
    const token = this.tokens.get('player', this.pin());
    if (token) {
      this.follow(this.pin(), token);
    }
  }

  protected joined({ pin, token }: Joined): void {
    this.tokens.set('player', pin, token);
    if (pin === this.pin()) {
      this.follow(pin, token);
    } else {
      // The address says which game; the page at it finds the token.
      void this.router.navigate(['/play', pin]);
    }
  }

  protected joinAgain(): void {
    this.session.reset();
    this.following.set(false);
    // Another tab may have joined again already.
    this.adopt();
  }

  /** The form was sent for a game that this browser is in. */
  protected resume(pin: string): void {
    if (pin === this.pin()) {
      this.adopt();
    } else {
      void this.router.navigate(['/play', pin]);
    }
  }

  private follow(pin: string, token: string): void {
    this.session.follow('player', pin, token);
    this.following.set(true);
  }
}
