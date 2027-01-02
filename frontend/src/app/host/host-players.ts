import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { timer } from 'rxjs';
import { Problem } from '../api/problem';
import { ConnectionStatus } from '../game/connection-status';
import { GameSession } from '../game/game-session';
import { PlayerEntry } from '../game/game-state';
import { SETTLE } from '../game/settle';
import { Timer } from '../game/timer';
import { Dialog } from '../ui/dialog';
import { Icon } from '../ui/icon';
import { LockButton } from './lock-button';
import { PlayerList, PlayerRow } from './player-list';

/** How many players a game holds. */
const MOST = 200;

/** A removal that the server did not do, and whose it was. */
export interface FailedRemoval {
  id: string;
  name: string;
  problem: Problem;
}

/**
 * The players during a game, in a dialog over the screen. The game goes on behind it, so it says
 * how much time is left. While it is open no row moves or goes: a player who joins is added last,
 * and one who is removed stays, struck through.
 */
@Component({
  selector: 'app-host-players',
  imports: [ConnectionStatus, Dialog, Icon, LockButton, PlayerList, Timer, TranslatePipe],
  host: { '(click)': 'pressed($event)', '(document:keydown.escape)': 'escape($event)' },
  template: `
    @let state = session.state()!;
    <app-dialog labelledBy="players-title" [tall]="true" (closed)="closed.emit()">
      <div class="top">
        <!-- As wide as with the most players, so that a change of digits wraps nothing. -->
        <h2
          id="players-title"
          class="steady"
          tabindex="-1"
          data-first-focus
          [attr.data-widest]="'host.playerCount' | translate: { count: MOST }"
        >
          <span>{{
            (state.playerCount === 1 ? 'host.onePlayer' : 'host.playerCount')
              | translate: { count: state.playerCount }
          }}</span>
        </h2>
        <button type="button" class="button quiet" (click)="close()">
          <app-icon name="cross" />{{ 'app.close' | translate }}
        </button>
        <div class="now">
          <span
            class="soft steady"
            [attr.data-widest]="
              'game.questionOf'
                | translate: { number: state.questionCount, count: state.questionCount }
            "
          >
            <span>
              @if (state.state === 'PAGE') {
                {{ 'game.infoPage' | translate }}
              } @else {
                {{
                  'game.questionOf'
                    | translate: { number: state.questionNumber, count: state.questionCount }
                }}
              }
            </span>
          </span>
          <!-- All in one place, as high as the tallest, so that the list stays where it is. -->
          <span class="how">
            @if (state.question?.timing === 'none') {
              <strong [class.unseen]="state.state !== 'QUESTION_OPEN'">{{
                'host.waitingShort' | translate
              }}</strong>
            } @else {
              <app-timer
                [class.unseen]="state.state !== 'QUESTION_OPEN'"
                [limit]="state.question?.timeLimitMillis ?? 0"
              />
            }
            <strong [class.unseen]="state.state !== 'QUESTION_READING'">{{
              'game.answersComing' | translate
            }}</strong>
            <strong [class.unseen]="state.state !== 'QUESTION_CLOSED'">{{
              'host.screen.closed' | translate
            }}</strong>
            <strong [class.unseen]="state.state !== 'LEADERBOARD'">{{
              'host.screen.leaderboard' | translate
            }}</strong>
          </span>
        </div>
      </div>
      <!-- The page behind is out of reach, also for screen readers: said here too. -->
      <p class="visually-hidden" role="status">
        @if (state.state !== 'QUESTION_OPEN' && state.state !== 'QUESTION_READING') {
          {{
            (state.state === 'PAGE'
              ? 'game.infoPage'
              : state.state === 'LEADERBOARD'
                ? 'host.screen.leaderboard'
                : 'host.screen.closed'
            ) | translate
          }}
        }
      </p>
      <p class="visually-hidden" role="status">
        @if (lastRemoved(); as name) {
          {{ 'host.removedName' | translate: { name } }}
        }
      </p>
      <!-- At the top: far from "Players", where a second press may follow. -->
      <div class="over-rows">
        <!-- Both have their room: locking moves no row. -->
        <p class="soft hint">
          <span [class.unseen]="state.locked">{{ 'host.removeHint' | translate }}</span>
          <span [class.unseen]="!state.locked">{{ 'host.removeHintLocked' | translate }}</span>
        </p>
        <app-lock-button
          [locked]="state.locked"
          [locking]="locking()"
          [quiet]="true"
          (toggled)="lockToggled.emit()"
        />
      </div>
      <div class="listing">
        @if (rows().length) {
          <app-player-list
            class="roll"
            [class.roomy]="said()"
            role="region"
            tabindex="0"
            [attr.aria-label]="'host.players' | translate"
            [rows]="rows()"
            [asking]="asking()"
            (removal)="remove($event)"
            (confirmation)="confirm($event)"
          />
        } @else {
          <p class="soft center">{{ 'host.emptyHint' | translate }}</p>
        }
        <!-- Over the end of the list: appearing and going, they move no row. -->
        <div class="messages">
          <!-- Short: it lies over the list. -->
          <app-connection-status [lost]="session.status() === 'lost'" detail="lobby.lostHost" />
          @if (problem(); as problem) {
            <div class="banner error" role="alert">
              <app-icon name="alert" />
              <p>{{ problem.key | translate }}</p>
            </div>
          }
          @if (failure(); as failure) {
            <div class="banner error" role="alert">
              <app-icon name="alert" />
              <p>
                {{ 'host.removeFailed' | translate: { name: failure.name } }}
                {{ failure.problem.key | translate }}
              </p>
            </div>
          }
        </div>
      </div>
    </app-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    /* Wraps rather than breaks a word, as with very large text on a narrow screen. */
    .top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-1) var(--space-3);
    }
    .top > .button {
      margin-inline-start: auto;
    }
    .now {
      order: 1;
      flex: 1 0 100%;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0 var(--space-3);
    }
    .steady {
      display: grid;
      font-variant-numeric: tabular-nums;
    }
    .steady > span,
    .steady::after {
      grid-area: 1 / 1;
    }
    .steady::after {
      content: attr(data-widest);
      visibility: hidden;
    }
    .over-rows {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 0 var(--space-3);
    }
    .hint {
      flex: 1 1 12em;
      font-size: 0.8em;
      display: grid;
    }
    .hint > span {
      grid-area: 1 / 1;
    }
    /* A low, wide window: one line, to leave the height to the list. */
    @media (max-height: 30em) and (min-width: 30em) {
      .top > .button {
        order: 1;
      }
      .now {
        order: 0;
        flex: 1 1 0;
        flex-wrap: nowrap;
        font-size: var(--text-small);
        white-space: nowrap;
      }
    }
    @media (max-width: 30rem) {
      .now {
        font-size: var(--text-small);
      }
    }
    .how {
      display: grid;
      justify-items: end;
      align-items: center;
      margin-inline-start: auto;
    }
    .how > * {
      grid-area: 1 / 1;
    }
    .unseen {
      visibility: hidden;
    }
    .listing {
      position: relative;
      display: flex;
      flex: 1;
      flex-direction: column;
      /* In a very low window the dialog scrolls rather than the list vanishing. */
      min-height: 8rem;
      /* Its height is measured below. */
      container-type: size;
    }
    .roll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      /* A scroll bar that appears would narrow the list, and move names to other places. */
      scrollbar-gutter: stable;
      /* Room for the focus outline and the label on the edge of the first row. */
      padding: var(--space-3) 2px var(--space-1);
    }
    /*
     * Once there has been a message, room after the last row to scroll it clear of one; added at
     * the end it moves nothing, and it stays, for taking it away would. Never so much that the
     * last row does not fit above it.
     */
    .roll.roomy {
      padding-block-end: clamp(var(--space-1), 100cqh - 7rem, 8rem);
    }
    .messages {
      position: absolute;
      inset-inline: 0;
      bottom: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .messages .banner {
      box-shadow: var(--shadow-raised);
    }
  `,
})
export class HostPlayers {
  /** Players whose removal has been asked for and not refused. */
  readonly pending = input.required<ReadonlySet<string>>();
  readonly failure = input.required<FailedRemoval | null>();
  readonly locking = input.required<boolean>();
  /** What the server refused to do, other than a removal. */
  readonly problem = input<Problem | null>(null);
  readonly removal = output<string>();
  readonly lockToggled = output();
  readonly closed = output();

  protected readonly session = inject(GameSession);
  private readonly dialog = viewChild.required(Dialog);
  /**
   * The press that opened the dialog may be followed by another in the same place, which must not
   * remove whoever is there.
   */
  private readonly settled = signal(false);
  private readonly asked = signal<string | null>(null);
  /** The player whose removal is being asked about. */
  protected readonly asking = signal<string | null>(null);
  private askedAt = 0;
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly MOST = MOST;
  /** A message has been shown here; see the styles. */
  protected readonly said = linkedSignal<boolean, boolean>({
    source: () =>
      this.session.status() === 'lost' || this.failure() !== null || this.problem() !== null,
    computation: (now, before) => now || !!before?.value,
  });

  private readonly here = computed(() => this.session.state()?.players ?? []);
  /** Everyone there has been since the dialog opened, in the order that they joined. */
  private readonly seen = linkedSignal<PlayerEntry[], PlayerEntry[]>({
    source: this.here,
    computation: (players, previous) => {
      const now = new Map(players.map((player) => [player.id, player]));
      const rows = (previous?.value ?? []).map((row) => now.get(row.id) ?? row);
      const known = new Set(rows.map((row) => row.id));
      return [...rows, ...players.filter((player) => !known.has(player.id))];
    },
  });
  protected readonly rows = computed<PlayerRow[]>(() => {
    const here = new Set(this.here().map((player) => player.id));
    const pending = this.pending();
    return this.seen().map((player) => ({
      ...player,
      removed: !here.has(player.id) || pending.has(player.id),
    }));
  });
  /** The name of whoever was last removed from here, for as long as that holds. */
  protected readonly lastRemoved = computed(
    () => this.rows().find((row) => row.id === this.asked() && row.removed)?.nickname,
  );

  constructor() {
    timer(SETTLE)
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.settled.set(true));
  }

  /** A press on a row's cross: asks, since the points are lost. */
  protected remove(playerId: string): void {
    if (!this.settled()) {
      return;
    }
    if (this.rows().find((row) => row.id === playerId)?.removed) {
      this.asking.set(null);
      return;
    }
    if (this.asking() !== playerId) {
      this.asking.set(playerId);
      this.askedAt = Date.now();
    }
    // The name of the question is read, and it is what a key now presses.
    this.focusIn(playerId, '.confirm');
  }

  protected confirm({ id, byKeyboard }: { id: string; byKeyboard: boolean }): void {
    // Enter twice in a row would answer at once; a pointer has had to move here.
    if (byKeyboard && Date.now() - this.askedAt < SETTLE) {
      return;
    }
    this.asking.set(null);
    this.asked.set(id);
    this.focusIn(id, '.name ~ button');
    this.removal.emit(id);
  }

  /** A press anywhere but on a button of the list takes the question away. */
  protected pressed(event: Event): void {
    if (!(event.target as Element).closest('.players button')) {
      this.asking.set(null);
    }
  }

  /** Escape takes the question away, and not the dialog with it. */
  protected escape(event: Event): void {
    const asking = this.asking();
    if (asking && this.rows().some((row) => row.id === asking && !row.removed)) {
      event.preventDefault();
      this.asking.set(null);
      this.focusIn(asking, '.name ~ button');
    }
  }

  /** Without scrolling, which would move the rows. */
  private focusIn(playerId: string, selector: string): void {
    afterNextRender(
      () =>
        this.host
          .querySelector<HTMLElement>(`[data-player="${playerId}"] ${selector}`)
          ?.focus({ preventScroll: true }),
      { injector: this.injector },
    );
  }

  protected close(): void {
    this.dialog().close();
  }
}
