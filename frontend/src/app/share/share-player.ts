import { NgComponentOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  PendingTasks,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Accounts } from '../account/accounts';
import { LoginLink } from '../account/login-link';
import { Problem, fieldErrorKey, toProblem } from '../api/problem';
import { ConnectionStatus } from '../game/connection-status';
import { FETCH_DESIGN_VIEW } from '../game/design/design-slot';
import { Points } from '../game/format';
import { GameApi } from '../game/game-api';
import { GameSession } from '../game/game-session';
import { GameTokens } from '../game/game-tokens';
import { InfoPage } from '../game/info-page';
import { GLANCE } from '../game/settle';
import { Steps } from '../game/steps';
import { AnswerSender, DRAFTS_AT } from '../play/answer-sender';
import { FETCH_GAME_VIEWS, GameViews } from '../play/fetch-game-views';
import { JoinDraft, asStored } from '../play/join-draft';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { randomUuid } from '../uuid';
import { Board, RunApi, shareUrl } from './share-api';
import { ShareApi, ShareSession } from './share-session';
import { useShareTexts } from './texts';

const MAX_NICKNAME = 20;

type View = 'loading' | 'front' | 'page' | 'answer' | 'result' | 'finished';

/** One person at a shared quiz: the first page with the scoreboard, and then their own run. */
@Component({
  selector: 'app-share-player',
  imports: [
    ConnectionStatus,
    Icon,
    InfoPage,
    LanguageChoice,
    LoginLink,
    NgComponentOutlet,
    Points,
    Steps,
    TranslatePipe,
  ],
  providers: [
    ShareSession,
    { provide: GameSession, useExisting: ShareSession },
    { provide: GameApi, useClass: ShareApi },
    {
      provide: DRAFTS_AT,
      // The server takes a draft of a run at most every five seconds.
      useValue: { url: (id: string) => `${shareUrl(id)}/run/draft`, pause: 5000 },
    },
    AnswerSender,
  ],
  template: `
    @switch (view()) {
      @case ('answer') {
        @if (views(); as views) {
          <!-- A question of its own each time: nothing scrolled or focused carries over. -->
          @for (number of [session.state()!.questionNumber]; track 'question ' + number) {
            <ng-container *ngComponentOutlet="views.PlayerAnswering; inputs: { number: number }" />
          }
        }
      }
      @case ('page') {
        @let state = session.state()!;
        <main class="phone player with-bar">
          <!-- Each page anew: it is read from its top. -->
          @for (key of [screen()]; track key) {
            <div class="scroll">
              <div class="stack tight">
                <div class="row spread small">
                  <span class="strong verbatim">{{ state.me?.nickname }}</span>
                  <span class="soft">{{
                    (state.me?.points === 1 ? 'game.pointOne' : 'game.points')
                      | translate: { points: (state.me?.points ?? 0 | points) }
                  }}</span>
                </div>
                <app-steps
                  [current]="state.questionNumber"
                  [count]="state.questionCount"
                  [over]="true"
                />
              </div>
              <app-info-page [design]="state.page!.design" [playback]="state.page!.playback" />
              <app-language-choice [docs]="false" />
            </div>
          }
          <div class="bar">
            <app-connection-status [lost]="lost()" detail="lobby.lostPlayer" />
            <button
              type="button"
              class="button primary wide big"
              [attr.aria-disabled]="session.going()"
              (click)="next()"
            >
              {{ onward() | translate }}
            </button>
          </div>
        </main>
      }
      @case ('result') {
        <main class="phone player with-bar">
          <div class="scroll">
            <app-language-choice [docs]="false" />
            @if (views(); as views) {
              <ng-container *ngComponentOutlet="views.PlayerResult" />
            }
          </div>
          <div class="bar">
            <app-connection-status [lost]="lost()" detail="lobby.lostPlayer" />
            <button
              type="button"
              class="button primary wide big"
              [attr.aria-disabled]="session.going()"
              (click)="next()"
            >
              {{ onward() | translate }}
            </button>
          </div>
        </main>
      }
      @case ('finished') {
        <main class="phone player">
          <app-language-choice />
          @if (views(); as views) {
            <ng-container *ngComponentOutlet="views.PlayerFinal" />
          }
        </main>
      }
      @default {
        <main class="phone player">
          <div class="row spread">
            <span class="wordmark"><app-icon name="logo" />{{ 'app.title' | translate }}</span>
            <app-language-choice class="push-end" />
          </div>
          @if (view() === 'loading') {
            <app-connection-status [lost]="lost()" detail="lobby.lostConnecting" />
          }
          @if (removed()) {
            <p class="banner" role="status">
              <app-icon name="alert" /><span>{{ 'share.gone' | translate }}</span>
            </p>
          }
          @if (board(); as board) {
            @if (view() === 'front') {
              <div class="stack tight">
                <h1 tabindex="-1" class="verbatim">{{ board.title }}</h1>
                <p class="soft">
                  {{
                    (board.questionCount === 1 ? 'share.oneQuestion' : 'share.questions')
                      | translate: { count: board.questionCount }
                  }}
                </p>
              </div>
              @if (board.open) {
                <form class="stack" novalidate (submit)="start($event)">
                  <p>{{ 'share.intro' | translate }}</p>
                  <div class="field">
                    <label for="nickname">{{ 'join.nickname' | translate }}</label>
                    <input
                      #field
                      class="input"
                      id="nickname"
                      autocomplete="nickname"
                      enterkeyhint="go"
                      [value]="nickname()"
                      (input)="type(field.value)"
                      [attr.aria-invalid]="fault() !== null"
                      [attr.aria-describedby]="fault() ? 'nickname-error' : null"
                    />
                    @if (fault(); as fault) {
                      <p class="field-error" role="alert" id="nickname-error">
                        <app-icon name="alert" /><span>{{ fault | translate: { max: 20 } }}</span>
                      </p>
                    }
                  </div>
                  @if (problem(); as problem) {
                    <p class="banner error" role="alert">
                      <app-icon name="alert" /><span>{{ problem.key | translate }}</span>
                    </p>
                  }
                  @if (loginEnded()) {
                    <p class="banner" role="alert">
                      <app-icon name="alert" /><span>{{ 'join.loginEnded' | translate }}</span>
                    </p>
                    <a class="button primary wide big" [appLogin]="'/q/' + shareId()">
                      {{ 'account.logIn' | translate }}
                    </a>
                    <button type="button" class="button wide big" (click)="startAsGuest()">
                      {{ 'join.asGuest' | translate }}
                    </button>
                  } @else {
                    <button
                      type="submit"
                      class="button primary wide big"
                      [attr.aria-disabled]="starting()"
                    >
                      {{ (starting() ? 'share.starting' : 'share.start') | translate }}
                    </button>
                  }
                  <!-- Below the button: it comes when the server has answered. -->
                  @let account = accounts.state();
                  @if (!loginEnded()) {
                    <div class="stack tight center">
                      @if (account.kind === 'user') {
                        <p class="soft">
                          {{ 'account.loggedInAs' | translate: { name: account.username } }}
                        </p>
                      } @else if (account.kind === 'guest' || account.kind === 'lapsed') {
                        <a class="button quiet" [appLogin]="'/q/' + shareId()">
                          {{ 'account.logIn' | translate }}
                        </a>
                      }
                    </div>
                  }
                </form>
              } @else {
                <p class="banner" role="status">
                  <app-icon name="alert" /><span>{{ 'share.closed' | translate }}</span>
                </p>
              }
              <section class="stack tight" aria-labelledby="board-heading">
                <h2 id="board-heading">{{ 'game.board' | translate }}</h2>
                <ol class="board">
                  @for (row of board.leaderboard; track row.number) {
                    <li>
                      <span class="number">{{ row.rank }}</span>
                      <span class="name verbatim">{{ row.nickname ?? '#' + row.number }}</span>
                      <span class="number">{{ row.points | points }}</span>
                    </li>
                  } @empty {
                    <li class="soft">{{ 'share.nobody' | translate }}</li>
                  }
                </ol>
              </section>
            }
          } @else if (loadProblem(); as problem) {
            <div class="banner error" role="alert">
              <app-icon name="alert" />
              <div class="stack tight">
                <p>{{ problem.key | translate }}</p>
                @if (problem.code !== 'share_not_found') {
                  <button type="button" class="button" (click)="load()">
                    {{ 'errors.retry' | translate }}
                  </button>
                }
              </div>
            </div>
          }
          @if (!loadProblem() && (view() === 'loading' || !board())) {
            <p class="soft center" role="status">{{ 'share.loading' | translate }}</p>
          }
        </main>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    h1 {
      overflow-wrap: anywhere;
    }
    .board {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      gap: var(--space-3);
      padding: var(--space-2) var(--space-3);
      border: var(--border-width) solid var(--color-line);
      border-radius: var(--radius-medium);
      background: var(--color-surface);
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class SharePlayer implements OnInit {
  readonly shareId = input.required<string>();

  protected readonly session = inject(ShareSession);
  protected readonly accounts = inject(Accounts);
  private readonly api = inject(RunApi);
  private readonly tokens = inject(GameTokens);
  private readonly names = inject(JoinDraft);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly board = signal<Board | null>(null);
  protected readonly loadProblem = signal<Problem | null>(null);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly views = signal<GameViews | null>(null);
  /** This browser has a run, which is followed. */
  private readonly following = signal(false);
  protected readonly starting = signal(false);
  protected readonly loginEnded = signal(false);
  private guest = false;
  private readonly typed = signal<string | null>(null);
  /** What is wrong with the nickname, as a translation key, and what was refused. */
  private readonly refused = signal<{ nickname: string; key: string } | null>(null);
  private readonly sent = signal(false);
  /** When what is on the screen appeared: a press just after was not meant for it. */
  private shownAt = -Infinity;

  protected readonly nickname = computed(() => {
    const account = this.accounts.state();
    const own = account.kind === 'user' ? account.nickname : undefined;
    return this.typed() ?? own ?? this.names.last();
  });
  protected readonly fault = computed(() => {
    const nickname = asStored(this.nickname());
    const refused = this.refused();
    if (refused?.nickname === nickname) {
      return refused.key;
    }
    if (!this.sent()) {
      return null;
    }
    return !nickname
      ? 'join.nicknameMissing'
      : nickname.length > MAX_NICKNAME
        ? fieldErrorKey('too_long')
        : null;
  });

  /** The run was taken off the scoreboard, or the share removed. */
  protected readonly removed = computed(() => !!this.session.ended());
  protected readonly view = computed<View>(() => {
    const state = this.session.state();
    if (!this.following() || this.session.ended()) {
      return 'front';
    }
    if (!state || !this.views()) {
      return 'loading';
    }
    if (state.state === 'FINISHED') {
      return 'finished';
    }
    if (state.state === 'PAGE') {
      return 'page';
    }
    return state.state === 'QUESTION_CLOSED' ? 'result' : 'answer';
  });
  /** Which screen it is: a question, or one page. */
  protected readonly screen = computed(() => {
    const state = this.session.state();
    return `${this.view()} ${state?.questionNumber} ${state?.page?.number ?? 0}`;
  });
  /** What the button that goes on says: what comes. */
  protected readonly onward = computed(() => {
    const state = this.session.state()!;
    if (state.nextPage) {
      return 'share.goOn';
    }
    if (state.questionNumber === state.questionCount) {
      return 'share.result';
    }
    return state.state === 'PAGE' ? 'share.goOn' : 'share.next';
  });
  protected readonly lost = computed(() => this.session.status() === 'lost');

  constructor() {
    useShareTexts();
    const sender = inject(AnswerSender);
    effect(() => sender.game(this.shareId()));
    const fetchDesignView = inject(FETCH_DESIGN_VIEW);
    const fetchGameViews = inject(FETCH_GAME_VIEWS);
    const pending = inject(PendingTasks);
    const fetch = () => {
      void fetchDesignView().catch(() => undefined);
      void pending.run(() =>
        fetchGameViews().then(
          (views) => this.views.set(views),
          () => undefined,
        ),
      );
    };
    fetch();
    // A fetch that failed is tried again when the next question is asked for.
    effect(() => {
      this.session.state();
      if (untracked(this.views) === null) {
        untracked(fetch);
      }
    });
    // The share may be gone, or the run: then the first page says what is left.
    effect(() => {
      if (this.session.ended()) {
        untracked(() => this.load());
      }
    });
    // On to the new heading when what was read or pressed is gone.
    let last: string | null = null;
    effect(() => {
      const current = this.screen();
      const moved = last !== null && last !== current;
      last = current;
      if (moved) {
        untracked(() => {
          this.shownAt = performance.now();
          afterNextRender(
            () => this.host.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }),
            { injector: this.injector },
          );
        });
      }
    });
  }

  ngOnInit(): void {
    this.accounts.refresh();
    const token = this.tokens.get('player', this.shareId());
    if (token) {
      this.follow(token);
    } else {
      this.load();
    }
  }

  protected load(): void {
    this.loadProblem.set(null);
    this.api
      .board(this.shareId(), null)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (board) => this.board.set(board),
        error: (error: unknown) => {
          this.board.set(null);
          this.loadProblem.set(toProblem(error));
        },
      });
  }

  protected type(value: string): void {
    this.typed.set(value);
    this.problem.set(null);
  }

  protected start(event: Event): void {
    event.preventDefault();
    this.sent.set(true);
    const nickname = asStored(this.nickname());
    if (this.starting() || !nickname || nickname.length > MAX_NICKNAME) {
      this.host.querySelector<HTMLElement>('#nickname')?.focus();
      return;
    }
    const id = this.shareId();
    // Kept until the run is there: should the answer be lost, the same run is given again.
    const key = `sunquizzed.share.${id}`;
    const joinId = kept(key) ?? randomUuid();
    keep(key, joinId);
    this.starting.set(true);
    this.problem.set(null);
    this.refused.set(null);
    const asAccount = this.accounts.state().kind === 'user' && !this.guest;
    this.api
      .start(id, joinId, nickname, asAccount)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (token) => {
          this.starting.set(false);
          keep(key, null);
          this.names.joined(nickname);
          this.tokens.set('player', id, token);
          this.follow(token);
        },
        error: (error: unknown) => {
          this.starting.set(false);
          this.fail(toProblem(error), nickname);
        },
      });
  }

  protected startAsGuest(): void {
    this.guest = true;
    this.loginEnded.set(false);
    this.host.querySelector('form')!.requestSubmit();
  }

  private fail(problem: Problem, nickname: string): void {
    const field = problem.fields.find((each) => each.pointer === '/nickname');
    if (problem.code === 'login_required') {
      this.loginEnded.set(true);
      this.accounts.refresh();
    } else if (problem.code === 'nickname_taken' || field) {
      const key = !field
        ? problem.key
        : field.kind === 'invalid'
          ? 'join.nicknameInvalid'
          : fieldErrorKey(field.kind);
      this.refused.set({ nickname, key });
      this.host.querySelector<HTMLElement>('#nickname')?.focus();
    } else {
      this.problem.set(problem);
      // Closed since the page was opened.
      if (problem.code === 'share_closed' || problem.code === 'share_not_found') {
        this.load();
      }
    }
  }

  private follow(token: string): void {
    this.session.follow('player', this.shareId(), token);
    this.following.set(true);
  }

  protected next(): void {
    if (performance.now() - this.shownAt >= GLANCE) {
      this.session.next();
    }
  }
}

function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Without storage, a lost answer means a new run.
  }
}
