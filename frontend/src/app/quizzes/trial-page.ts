import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  OnInit,
  afterRenderEffect,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Subscription, map, switchMap, tap } from 'rxjs';
import { LoginLink } from '../account/login-link';
import { Problem, toProblem } from '../api/problem';
import { ConnectionStatus } from '../game/connection-status';
import { GameApi } from '../game/game-api';
import { GameSession } from '../game/game-session';
import { hasClosed } from '../game/game-state';
import { GameTokens } from '../game/game-tokens';
import { LiveConnection } from '../game/live-connection';
import { Icon } from '../ui/icon';
import { LanguageChoice } from '../ui/language-choice';
import { sizeWatcher } from '../ui/resize';
import { useQuizTexts } from './texts';
import { TrialApi } from './trial-api';

type Side = 'phone' | 'screen';

/** The window that each page is given, which is then scaled to the room there is. */
const SIZES: Record<Side, { width: number; height: number }> = {
  phone: { width: 390, height: 740 },
  screen: { width: 1280, height: 720 },
};
/** Too small for the two beside each other: one at a time, each in a window of its own size. */
const NARROW = '(max-width: 63.99rem), (max-height: 29.99rem)';

interface Trial {
  pin: string;
  host: SafeResourceUrl;
  player: SafeResourceUrl;
}

/** `/quizzes/:quizId/try`: the host plays the quiz alone, with both screens of a game. */
@Component({
  selector: 'app-trial',
  imports: [ConnectionStatus, Icon, LanguageChoice, LoginLink, RouterLink, TranslatePipe],
  providers: [GameSession],
  template: `
    <main>
      <header>
        <a class="button quiet" [routerLink]="['/quizzes', quizId()]">
          <app-icon name="back" /><span class="back-label">{{ 'trial.back' | translate }}</span>
        </a>
        <h1 tabindex="-1" [class.visually-hidden]="narrow()">
          {{
            session.state()
              ? ('trial.title' | translate: { title: session.state()!.quizTitle })
              : ('trial.heading' | translate)
          }}
        </h1>
        <app-language-choice class="push-end" [docs]="false" />
        <button
          type="button"
          class="button"
          [class.primary]="over()"
          [attr.aria-disabled]="opening()"
          (click)="start()"
        >
          {{ 'trial.again' | translate }}
        </button>
      </header>

      <!-- Its room is kept: nothing below moves when it speaks. -->
      <p class="note soft" role="status">
        @if (opening()) {
          {{ 'trial.starting' | translate }}
        } @else if (session.ended() && !finished()) {
          {{ 'trial.over' | translate }}
        } @else if (finished()) {
          {{ 'trial.done' | translate }}
        }
      </p>

      @if (narrow()) {
        <div class="switch" role="group" [attr.aria-label]="'trial.which' | translate">
          @for (side of sides; track side) {
            <button
              type="button"
              class="button"
              [class.primary]="shown() === side"
              [attr.aria-pressed]="shown() === side"
              (click)="shown.set(side)"
            >
              @if (shown() === side) {
                <app-icon name="check" />
              }
              <span>{{ 'trial.' + side | translate }}</span>&ngsp;
              <!-- Room for it from the start: the buttons keep their size. -->
              <span class="waits" [class.unseen]="shown() === side || waiting() !== side">
                <app-icon name="clock" />{{ 'trial.waits' | translate }}
              </span>
            </button>
          }
        </div>
      }

      <div #stage class="stage-room" [class.narrow]="narrow()">
        @if (problem(); as problem) {
          <div class="banner error" role="alert">
            <app-icon name="alert" />
            <div class="stack tight">
              <p>{{ problem.key | translate }}</p>
              @if (problem.code === 'login_required') {
                <a class="button" [appLogin]="'/quizzes/' + quizId() + '/try'">
                  {{ 'account.logIn' | translate }}
                </a>
              }
            </div>
          </div>
        } @else if (blocked()) {
          <p class="banner error" role="alert">
            <app-icon name="alert" /><span>{{ 'trial.noStorage' | translate }}</span>
          </p>
        }
        <!-- Both screens would only wait: what is wrong is said in their place. -->
        @if (live.blocked()) {
          <app-connection-status [lost]="true" detail="lobby.lostHost" />
        } @else if (trial(); as trial) {
          @for (game of [trial]; track game.pin) {
            @for (side of sides; track side) {
              <section [class.hidden]="narrow() && shown() !== side">
                @if (!narrow()) {
                  <h2>{{ 'trial.' + side | translate }}</h2>
                }
                @let box = boxes()[side];
                <div class="box" [style.width.px]="box.width" [style.height.px]="box.height">
                  <iframe
                    [attr.data-side]="side"
                    [src]="side === 'phone' ? game.player : game.host"
                    [title]="'trial.' + side | translate"
                    [style.width.px]="box.inner.width"
                    [style.height.px]="box.inner.height"
                    [style.transform]="'scale(' + box.scale + ')'"
                    allow="autoplay; fullscreen"
                  ></iframe>
                </div>
              </section>
            }
          }
        }
      </div>
    </main>
  `,
  styles: `
    :host {
      display: block;
    }
    :host > main {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      height: 100dvh;
      padding: var(--space-2);
      overflow: hidden;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
    }
    /* One row also at 320 px, as in the studio: what has only its icon is still said. */
    @media (max-width: 56rem) {
      header {
        gap: var(--space-1);
      }
      header .button {
        min-width: var(--size-target);
        padding-inline: var(--space-2);
        font-size: var(--text-small);
      }
      .back-label,
      header ::ng-deep app-language-choice .name {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    }
    h1 {
      flex: 1 1 8rem;
      overflow: hidden;
      font-size: var(--text-body);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .note {
      min-height: 1.5em;
      text-align: center;
    }
    .switch {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-2);
    }
    .switch .button {
      flex-wrap: wrap;
      align-content: center;
      justify-content: center;
      padding-inline: var(--space-2);
    }
    .waits {
      display: flex;
      flex-basis: 100%;
      align-items: center;
      justify-content: center;
      gap: var(--space-1);
    }
    .stage-room {
      display: flex;
      flex: 1;
      align-items: flex-start;
      justify-content: center;
      gap: var(--space-4);
      min-height: 0;
      position: relative;
    }
    .box {
      /* The border is around the page, not over its edge. */
      box-sizing: content-box;
      position: relative;
      overflow: hidden;
      border: var(--border-width) solid var(--color-edge);
      border-radius: var(--radius-large);
    }
    iframe {
      position: absolute;
      top: 0;
      left: 0;
      border: 0;
      transform-origin: top left;
    }
    h2 {
      font-size: var(--text-body);
      text-align: center;
    }
    /* Both stay in the page, at their size, so that each follows the game. */
    .narrow section {
      position: absolute;
      inset: 0;
    }
    .narrow section.hidden {
      visibility: hidden;
    }
    .banner {
      align-self: flex-start;
    }
  `,
  host: {
    '(window:resize)': 'measure()',
    '(window:pagehide)': 'leave()',
    '(window:pageshow)': 'restore($event)',
  },
})
export class TrialPage implements OnInit {
  /** From the route. */
  readonly quizId = input.required<string>();

  protected readonly session = inject(GameSession);
  protected readonly live = inject(LiveConnection);
  private readonly api = inject(GameApi);
  private readonly trials = inject(TrialApi);
  private readonly tokens = inject(GameTokens);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly small = inject(DOCUMENT).defaultView!.matchMedia?.(NARROW);
  private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');

  /** In the order that they stand. */
  protected readonly sides: Side[] = ['screen', 'phone'];
  protected readonly trial = signal<Trial | null>(null);
  protected readonly opening = signal(false);
  protected readonly problem = signal<Problem | null>(null);
  protected readonly blocked = signal(false);
  protected readonly narrow = signal(this.small?.matches ?? false);
  /** The one that is seen when there is room for one only. It changes only when asked to. */
  protected readonly shown = signal<Side>('phone');
  protected readonly boxes = signal({ screen: box(SIZES.screen), phone: box(SIZES.phone) });
  protected readonly finished = computed(() => this.session.state()?.state === 'FINISHED');
  protected readonly over = computed(() => this.finished() || !!this.session.ended());
  /** Which of the two the game waits for a press on. */
  protected readonly waiting = computed<Side | null>(() => {
    const state = this.session.state();
    if (!state || this.session.ended()) {
      return null;
    }
    if (state.state === 'QUESTION_OPEN') {
      return state.answers?.received ? null : 'phone';
    }
    return hasClosed(state) || state.state === 'PAGE' ? 'screen' : null;
  });

  /** The game that is to be ended when the page is left. */
  private current: { pin: string; token: string; playerToken: string } | null = null;
  private request: Subscription | null = null;

  constructor() {
    useQuizTexts();
    this.destroyRef.onDestroy(() => this.leave());
    const watch = sizeWatcher(() => this.measure());
    let watching = false;
    afterRenderEffect(() => {
      this.trial();
      this.narrow();
      if (!watching) {
        watching = true;
        watch(this.stage().nativeElement);
      }
      this.measure();
    });
  }

  ngOnInit(): void {
    this.start();
  }

  /** A new trial, which takes the place of one that is here. */
  protected start(): void {
    if (this.opening()) {
      return;
    }
    this.leave();
    this.problem.set(null);
    this.blocked.set(false);
    this.opening.set(true);
    this.shown.set('phone');
    this.request = this.trials
      .create(this.quizId())
      .pipe(
        tap((game) => (this.current = game)),
        // Before the pages are there: they never show a lobby.
        switchMap((game) =>
          this.api.advance(game.pin, game.token, 'LOBBY', 0).pipe(map(() => game)),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ pin, token, playerToken }) => {
          this.opening.set(false);
          const host = this.trials.keep('host', pin, token);
          if (!host || !this.trials.keep('player', pin, playerToken)) {
            this.leave();
            this.blocked.set(true);
            return;
          }
          this.session.follow('host', pin, token);
          this.trial.set({
            pin,
            host: this.page(`/host/${pin}`),
            player: this.page(`/play/${pin}`),
          });
        },
        error: (error: unknown) => {
          this.opening.set(false);
          this.problem.set(toProblem(error));
        },
      });
  }

  /** Nothing of a trial stays behind. */
  protected leave(): void {
    this.request?.unsubscribe();
    this.opening.set(false);
    const game = this.current;
    if (!game) {
      return;
    }
    this.current = null;
    if (!this.over()) {
      this.trials.finishOnLeave(game.pin, game.token);
    }
    this.tokens.forget('host', game.pin, game.token);
    this.tokens.forget('player', game.pin, game.playerToken);
    this.trial.set(null);
    this.session.reset();
  }

  /** Back to a page that the browser kept: its trial was ended when it was left. */
  protected restore(event: PageTransitionEvent): void {
    if (event.persisted) {
      this.start();
    }
  }

  /**
   * Beside each other, each page gets a window of the size it is meant for, scaled to the room.
   * Alone, it gets the room itself, so that what is pressed keeps its size.
   */
  protected measure(): void {
    this.narrow.set(this.small?.matches ?? false);
    const stage = this.stage().nativeElement;
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (!width || !height) {
      return;
    }
    // The border of the box.
    const edge = 2;
    if (this.narrow()) {
      const room = box({ width: width - edge, height: height - edge });
      this.boxes.set({ screen: room, phone: room });
      return;
    }
    const tall = height - edge - (stage.querySelector('h2')?.offsetHeight ?? 0);
    const phone = box(SIZES.phone, Math.min(1, tall / SIZES.phone.height));
    const left =
      width - phone.width - 2 * edge - (parseFloat(getComputedStyle(stage).columnGap) || 0);
    const screen = box(
      SIZES.screen,
      Math.min(1, tall / SIZES.screen.height, left / SIZES.screen.width),
    );
    this.boxes.set({ screen, phone });
  }

  private page(path: string): SafeResourceUrl {
    // Our own, with a PIN of six digits: see `TrialApi.create`.
    return this.sanitizer.bypassSecurityTrustResourceUrl(path);
  }
}

/** The room a page takes, scaled, and the window that it is given. */
function box(inner: { width: number; height: number }, scale = 1) {
  return { width: inner.width * scale, height: inner.height * scale, inner, scale };
}
