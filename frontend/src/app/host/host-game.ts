import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable, Subscription, timer } from 'rxjs';
import { LoginLink } from '../account/login-link';
import { useAccountTexts } from '../account/texts';
import { LoadError } from '../api/load-error';
import { Problem, toProblem } from '../api/problem';
import { ConnectionStatus } from '../game/connection-status';
import { GameApi } from '../game/game-api';
import { GameSession } from '../game/game-session';
import { PlayerEntry, formatPin, waitingAnswers } from '../game/game-state';
import { SETTLE } from '../game/settle';
import { Steps } from '../game/steps';
import { Dialog } from '../ui/dialog';
import { HelpDialog } from '../help/help-dialog';
import { Icon } from '../ui/icon';
import { keyDistance } from '../ui/scroll';
import { joinAddress } from './address';
import { HostEntry } from './host-entry';
import { HostFinal } from './host-final';
import { HostInfo } from './host-info';
import { HostLeaderboard } from './host-leaderboard';
import { FailedRemoval, HostPlayers } from './host-players';
import { LockButton } from './lock-button';
import { HostQuestion } from './host-question';
import { JudgingList } from './judging-list';
import { useHostTexts } from './texts';
import { PlayerList } from './player-list';
import { QrCode } from './qr-code';
import { LanguageChoice } from '../ui/language-choice';
import { Help } from '../help/help';

type View =
  | 'notHost'
  | 'gone'
  | 'connecting'
  | 'lobby'
  | 'page'
  | 'reading'
  | 'question'
  | 'closed'
  | 'leaderboard'
  | 'finished';

/** From how many players the list says how it is ordered. */
const MANY = 20;
/**
 * How long a removed player's row stays at least. Were it to go at once, the next one would move under the
 * pointer, and a second press would remove them too.
 */
export const HOLD = 4000;

/** A player whose removal was asked for. */
interface Held {
  player: PlayerEntry;
  /** Who joined before, which keeps the row in its place while others come and go. */
  before: Set<string>;
}

@Component({
  selector: 'app-host-game',
  imports: [
    Help,
    LanguageChoice,
    ConnectionStatus,
    Dialog,
    HelpDialog,
    HostFinal,
    HostInfo,
    HostLeaderboard,
    HostPlayers,
    LockButton,
    HostQuestion,
    Icon,
    JudgingList,
    LoadError,
    LoginLink,
    NgTemplateOutlet,
    PlayerList,
    QrCode,
    RouterLink,
    Steps,
    TranslatePipe,
  ],
  providers: [GameSession, HostEntry],
  templateUrl: './host-game.html',
  styleUrl: './host-game.css',
  host: {
    '(document:keydown)': 'scrollByKey($event)',
    '(window:online)': 'entry.recover()',
  },
})
export class HostGame implements OnInit {
  readonly pin = input.required<string>();

  protected readonly session = inject(GameSession);
  private readonly api = inject(GameApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly window = inject(DOCUMENT).defaultView!;

  /** A touch comes without warning: with a touch screen, nothing in the list moves by itself. */
  private readonly touch = this.window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
  /** A window too small for the lobby's two columns; see the styles. */
  private readonly small = this.window.matchMedia?.('(max-width: 50rem), (max-height: 31.99rem)');
  protected readonly compact = signal(this.small?.matches ?? false);

  protected readonly view = computed<View>(() => {
    const state = this.session.state();
    // The final screen stays when the server removes the game.
    if (this.session.ended() && state?.state !== 'FINISHED') {
      return 'gone';
    }
    if (!state) {
      return this.entry.hosting() ? 'connecting' : 'notHost';
    }
    switch (state.state) {
      case 'LOBBY':
        return 'lobby';
      case 'PAGE':
        return 'page';
      case 'QUESTION_READING':
        return 'reading';
      case 'QUESTION_OPEN':
        return 'question';
      case 'QUESTION_CLOSED':
        return 'closed';
      case 'LEADERBOARD':
        return 'leaderboard';
      case 'FINISHED':
        return 'finished';
    }
  });
  /** Which screen it is: a view of one question, or one page. */
  private readonly screen = computed(() => {
    const state = this.session.state();
    const part = state?.page?.number ?? state?.question?.step ?? 1;
    return `${this.view()} ${state?.questionNumber ?? 0} ${part}`;
  });
  private readonly settled = signal<string | null>(null);
  protected readonly settling = computed(
    () => this.settled() !== null && this.settled() !== this.screen(),
  );
  protected readonly entry = inject(HostEntry);

  private readonly held = signal<ReadonlyMap<string, Held>>(new Map());
  protected readonly players = computed(() => this.session.state()?.players ?? []);
  /**
   * What the list shows: the players and those just removed, in the order that they joined, so
   * that a player who joins moves no one.
   */
  protected readonly rows = computed(() => {
    const held = this.held();
    const rows = this.players().map((player) => ({ ...player, removed: held.has(player.id) }));
    for (const { player, before } of held.values()) {
      if (!rows.some((row) => row.id === player.id)) {
        const place = rows.filter((row) => before.has(row.id)).length;
        rows.splice(place, 0, { ...player, removed: true });
      }
    }
    return rows;
  });
  protected readonly many = computed(() => this.players().length > MANY);
  protected readonly address = computed(() =>
    joinAddress(this.session.state()?.publicUrl, this.window.location.origin),
  );
  protected readonly shownPin = computed(() => formatPin(this.pin()));
  protected readonly joinUrl = computed(() => `${this.address().origin}/play/${this.pin()}`);

  protected readonly problem = signal<Problem | null>(null);
  /** The screen that a step on was asked for from, while the answer is awaited. */
  private readonly asked = signal<string | null>(null);
  protected readonly sending = computed(() => this.asked() === this.screen());
  /** The button that takes the game one step on. */
  protected readonly next = computed(() => {
    const state = this.session.state();
    switch (this.view()) {
      // Only time ends the reading. The button to end the question has its room kept, unseen.
      case 'reading':
        return { key: 'host.closeNow', primary: false, unseen: true };
      case 'question': {
        // With clues the button brings the next one, and at the last it ends the question.
        const { step, stepCount } = state!.question!;
        const more = !!stepCount && step! < stepCount;
        return { key: more ? 'host.nextClue' : 'host.closeNow', primary: false };
      }
      // With a page to come, the last two of these would not be true.
      case 'closed': {
        const last = state!.questionNumber === state!.questionCount;
        const key = !last ? 'host.toLeaderboard' : state!.nextPage ? 'host.next' : 'host.toFinal';
        return { key, primary: true };
      }
      case 'leaderboard':
        return { key: state!.nextPage ? 'host.next' : 'host.nextQuestion', primary: true };
      case 'page': {
        const last = !state!.nextPage && state!.questionNumber === state!.questionCount;
        return { key: last ? 'host.toFinal' : 'host.next', primary: true };
      }
      default:
        return null;
    }
  });
  /** How many distinct answers the host has yet to judge, which holds the game where it is. */
  protected readonly waiting = computed(() => {
    const state = this.session.state();
    return state ? waitingAnswers(state) : 0;
  });
  protected readonly unjudged = computed(() => this.view() === 'closed' && this.waiting() > 0);
  /** A free text question whose answers can be looked at here, now that it is closed. */
  protected readonly judgeable = computed(
    () =>
      (this.view() === 'closed' || this.view() === 'leaderboard') &&
      !!this.session.state()!.answers?.groups,
  );
  protected readonly ending = signal(false);
  protected readonly locking = signal(false);
  protected readonly dialog = signal<'help' | 'end' | 'players' | 'answers' | null>(null);
  /** Players whose removal during the game has been asked for and not refused. */
  protected readonly pending = signal<ReadonlySet<string>>(new Set());
  private readonly removalFailure = signal<FailedRemoval | null>(null);
  /** Nothing to say if the player is gone all the same, as when only the answer was lost. */
  protected readonly failure = computed(() => {
    const failure = this.removalFailure();
    return failure && this.players().some((player) => player.id === failure.id) ? failure : null;
  });
  /** The list that has just opened by itself takes no press: none was made for it. */
  protected readonly fresh = signal(false);
  private readonly openDialog = viewChild(Dialog);
  private readonly roll = viewChild('roll', { read: ElementRef<HTMLElement> });
  /**
   * The pointer has moved over the list of players: nothing in it may then move by itself. One
   * that only rests there, as after the click that opened the page, is not counted.
   */
  private hovering = false;
  /** The list follows to its end until the host scrolls back from there. */
  private atEnd = true;
  private lastTop = 0;
  /** Removed players whose row has stayed long enough. */
  private readonly due = new Set<string>();

  constructor() {
    useAccountTexts();
    useHostTexts();
    const resized = () => this.compact.set(this.small!.matches);
    this.small?.addEventListener('change', resized);
    this.destroyRef.onDestroy(() => this.small?.removeEventListener('change', resized));
    // With the server back, that it did not answer is old news.
    let status = this.session.status();
    effect(() => {
      const now = this.session.status();
      untracked(() => {
        if (status === 'lost' && now === 'live') {
          if (this.problem()?.outcomeUnknown) {
            this.problem.set(null);
          }
          if (this.removalFailure()?.problem.outcomeUnknown) {
            this.removalFailure.set(null);
          }
        }
        status = now;
      });
    });
    let last: View | null = null;
    let settle: Subscription | null = null;
    effect(() => {
      const view = this.view();
      const screen = this.screen();
      untracked(() => {
        settle?.unsubscribe();
        const before = last;
        last = view;
        if (before === null || before === 'connecting') {
          this.settled.set(screen);
          return;
        }
        settle = timer(SETTLE).subscribe(() => this.settled.set(screen));
        this.problem.set(null);
        this.removalFailure.set(null);
        // A new clue is the same screen: it stays where the host has scrolled to.
        if (view === 'question' && before === view) {
          return;
        }
        const past = view !== 'closed' && view !== 'leaderboard';
        if (
          view === 'finished' ||
          view === 'gone' ||
          before === 'lobby' ||
          (past && this.dialog() === 'answers')
        ) {
          this.dialog.set(null);
        }
        // What had the focus may be gone with the screen: on to the new heading.
        this.afterRender(() => {
          // The new screen is read from its top. Options that appear under a question are not a
          // new screen for the eye: it stays where the host has scrolled to.
          if (!(before === 'reading' && view === 'question')) {
            this.host.nativeElement.querySelector('main')?.scrollTo?.({ top: 0 });
          }
          const active = this.window.document.activeElement;
          // A page is read from its heading, also when the button that brought it stays.
          const gone = !active || active === this.window.document.body;
          if (!this.dialog() && (view === 'page' || gone)) {
            this.focus('h1');
          }
        });
      });
    });
    this.destroyRef.onDestroy(() => settle?.unsubscribe());
    this.judgeOnceClosed();
    // Whoever just joined sees their name, as long as the host is not using the list. Not with a
    // touch screen: the row under a finger on its way down would become another.
    afterRenderEffect(() => {
      this.rows();
      const roll = this.roll()?.nativeElement;
      const free = !this.touch && !this.hovering && !roll?.contains(document.activeElement);
      if (roll && this.atEnd && free) {
        roll.scrollTop = roll.scrollHeight;
      }
    });
  }

  /**
   * A question that closes with answers that wait opens their list, once: what the host closes
   * stays closed until the page is loaded anew. Another dialog is not taken from under the host:
   * the list comes after it.
   */
  private judgeOnceClosed(): void {
    let done = 0;
    let settle: Subscription | null = null;
    effect(() => {
      const view = this.view();
      const waiting = this.waiting();
      const free = this.dialog() === null;
      untracked(() => {
        const question = this.session.state()?.questionNumber ?? 0;
        if (view !== 'closed' || !free || done === question) {
          return;
        }
        done = question;
        if (waiting) {
          this.dialog.set('answers');
          this.fresh.set(true);
          settle?.unsubscribe();
          settle = timer(SETTLE).subscribe(() => this.fresh.set(false));
        }
      });
    });
    this.destroyRef.onDestroy(() => settle?.unsubscribe());
  }

  ngOnInit(): void {
    this.entry.enter(this.pin());
  }

  protected start(): void {
    if (this.players().length) {
      this.goOn();
    }
  }

  /** Takes the step after the screen that is shown; the server refuses it if that is past. */
  protected goOn(): void {
    const state = this.session.state();
    if (!state || this.sending() || this.settling() || this.unjudged()) {
      return;
    }
    const screen = this.screen();
    this.asked.set(screen);
    this.send(
      this.api.advance(
        this.pin(),
        this.entry.token!,
        state.state,
        state.questionNumber,
        state.state === 'QUESTION_OPEN' ? state.question?.step : undefined,
        state.page?.number,
      ),
      () => {
        if (this.asked() === screen) {
          this.asked.set(null);
        }
      },
    );
  }

  /** A held key would take one step after another. */
  protected once(event: Event): void {
    if ((event as KeyboardEvent).repeat) {
      event.preventDefault();
    }
  }

  protected over(hovering: boolean): void {
    this.hovering = hovering;
    this.releaseDue();
  }

  protected scrolled(roll: HTMLElement): void {
    // Players who join after a scroll to the end, and before this, leave it short of the end:
    // only a move back up counts as leaving.
    if (roll.scrollHeight - roll.scrollTop - roll.clientHeight < 4) {
      this.atEnd = true;
    } else if (roll.scrollTop < this.lastTop) {
      this.atEnd = false;
    }
    this.lastTop = roll.scrollTop;
  }

  protected end(): void {
    this.openDialog()?.close();
    if (this.ending()) {
      return;
    }
    this.ending.set(true);
    this.send(this.api.finish(this.pin(), this.entry.token!), () => this.ending.set(false));
  }

  protected showPlayers(): void {
    this.removalFailure.set(null);
    this.dialog.set('players');
  }

  /** The dialog says which rows are struck through; it may be closed before the answer. */
  /** What the button says is the server's: a second press before that arrives changes nothing. */
  protected toggleLock(): void {
    if (this.locking()) {
      return;
    }
    this.locking.set(true);
    const locked = !this.session.state()!.locked;
    this.send(this.api.lock(this.pin(), this.entry.token!, locked), () => this.locking.set(false));
  }

  protected removeInGame(playerId: string): void {
    const name = this.players().find((player) => player.id === playerId)?.nickname ?? '';
    this.removalFailure.set(null);
    this.pending.update((pending) => new Set(pending).add(playerId));
    this.api
      .removePlayer(this.pin(), this.entry.token!, playerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (error: unknown) => {
          this.pending.update((pending) => {
            const rest = new Set(pending);
            rest.delete(playerId);
            return rest;
          });
          const problem = toProblem(error);
          if (problem.code === 'game_not_found') {
            this.session.end('game_not_found');
          } else {
            this.removalFailure.set({ id: playerId, name, problem });
          }
        },
      });
  }

  protected closeDialog(): void {
    this.openDialog()?.close();
  }

  protected remove(playerId: string): void {
    const joined = this.rows();
    const place = joined.findIndex((row) => row.id === playerId);
    if (place < 0 || this.held().has(playerId)) {
      return;
    }
    const before = new Set(joined.slice(0, place).map((row) => row.id));
    this.held.update((held) => new Map(held).set(playerId, { player: joined[place], before }));
    this.send(this.api.removePlayer(this.pin(), this.entry.token!, playerId), (removed) => {
      if (!removed) {
        this.release(playerId);
        return;
      }
      timer(HOLD)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          this.due.add(playerId);
          this.releaseDue();
        });
    });
  }

  /**
   * Rows that go move those after them: not while the pointer is there, and with a touch screen
   * not before the list itself goes.
   */
  private releaseDue(): void {
    if (this.hovering || this.touch) {
      return;
    }
    for (const playerId of this.due) {
      this.focusPast(playerId);
      this.release(playerId);
    }
    this.due.clear();
  }

  private release(playerId: string): void {
    this.held.update((held) => {
      const rest = new Map(held);
      rest.delete(playerId);
      return rest;
    });
  }

  /**
   * The keys scroll what is scrolled here, a list of players if it does and otherwise the
   * content, also with nothing in it focused, where the page has nothing of its own to scroll.
   */
  protected scrollByKey(event: KeyboardEvent): void {
    // The list scrolls by itself only where the lobby has two columns.
    const roll = this.host.nativeElement.querySelector('.roll');
    const scroller =
      roll && roll.scrollHeight > roll.clientHeight + 1
        ? roll
        : this.host.nativeElement.querySelector('main');
    const target = event.target as HTMLElement;
    const page = this.window.document.documentElement;
    if (
      !scroller ||
      this.dialog() ||
      scroller.contains(target) ||
      target.matches('input, select, textarea') ||
      // Space presses what has the focus.
      (event.key === ' ' && target.matches('a, button')) ||
      page.scrollHeight > page.clientHeight + 1
    ) {
      return;
    }
    const top = keyDistance(event, scroller);
    if (top !== null) {
      event.preventDefault();
      scroller.scrollBy({ top });
    }
  }

  /** The state that follows from a command arrives by itself; only a refusal is told here. */
  private send(request: Observable<unknown>, done: (succeeded: boolean) => void): void {
    this.problem.set(null);
    const screen = this.screen();
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => done(true),
      error: (error: unknown) => {
        done(false);
        const problem = toProblem(error);
        if (problem.code === 'game_not_found') {
          this.session.end('game_not_found');
        } else if (problem.code !== 'game_moved_on' && this.screen() === screen) {
          // Said only while the screen is the one it was sent from: after that it is old news.
          this.problem.set(problem);
        }
      },
    });
  }

  /** A row that goes takes the focus with it: on to the one that takes its place. */
  private focusPast(playerId: string): void {
    const rows = [...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-player]')];
    const place = rows.findIndex((row) => row.dataset['player'] === playerId);
    if (!rows[place]?.contains(this.window.document.activeElement)) {
      return;
    }
    const others = rows.filter((row) => row !== rows[place]);
    const next = others[Math.min(place, others.length - 1)]?.querySelector('button');
    if (next) {
      next.focus();
    } else {
      this.focus('h1');
    }
  }

  private focus(selector: string): void {
    // A frame of a trial must not take the focus from the one that is being used.
    if (this.session.state()?.trial && !this.window.document.hasFocus()) {
      return;
    }
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }

  private afterRender(callback: () => void): void {
    afterNextRender(callback, { injector: this.injector });
  }
}
