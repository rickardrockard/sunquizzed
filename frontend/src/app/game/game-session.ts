import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { GameState, Role } from './game-state';
import { GameTokens } from './game-tokens';
import { LiveConnection, Refusal } from './live-connection';

function deadlineIn(millis: number | undefined): number | null {
  return millis === undefined ? null : Date.now() + millis;
}

/** Which question, and which of its clues, or which page after it. */
export const moment = ({ questionNumber, question, page }: GameState) =>
  page ? `${questionNumber} page ${page.number}` : `${questionNumber} ${question?.step ?? 1}`;

/**
 * The game that a page takes part in: what the server last sent, and whether it can send more.
 * Provided by the page's component, so that the connection ends when the page goes away.
 */
@Injectable()
export class GameSession {
  private readonly connection = inject(LiveConnection);
  private readonly tokens = inject(GameTokens);

  /** Whether the player goes on to the next question, as no host does: a shared quiz. */
  readonly selfPaced: boolean = false;

  /** Kept while the connection is away. */
  readonly state = signal<GameState | null>(null);
  /** The question and step that were under way when the page first heard of the game. */
  found: string | null = null;
  readonly status = signal<'connecting' | 'live' | 'lost'>('connecting');
  /**
   * When the open question's time is up, by this device's clock: the time left that the server
   * sent, counted from when it arrived. The clock's own setting does not matter.
   */
  readonly deadline = signal<number | null>(null);
  /** Likewise, when the options of the question being read are due. */
  readonly readingDeadline = signal<number | null>(null);
  /** Set when the game is over for this participant; the token is then forgotten. */
  readonly ended = signal<Refusal | null>(null);
  /** Refused as one connection too many: nothing is tried until `retry`. */
  readonly crowded = signal(false);

  protected current: { role: Role; pin: string; token: string } | null = null;
  private subscription: Subscription | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.leave());
  }

  /** Whether this page is a host's in the game that it follows. */
  hosting(): boolean {
    return this.current?.role === 'host';
  }

  /** What proves who sends a command, such as an answer. Null when not in a game. */
  token(): string | null {
    return this.current?.token ?? null;
  }

  follow(role: Role, pin: string, token: string): void {
    this.reset();
    this.current = { role, pin, token };
    this.connect(token);
  }

  /** Connects again after `crowded`, keeping what was last shown. */
  retry(): void {
    if (this.current && this.crowded()) {
      this.crowded.set(false);
      this.status.set(this.state() ? 'lost' : 'connecting');
      this.connect(this.current.token);
    }
  }

  protected receive(state: GameState): void {
    this.deadline.set(deadlineIn(state.question?.timeLeftMillis));
    this.readingDeadline.set(deadlineIn(state.question?.readingTimeLeftMillis));
    this.found ??= moment(state);
    this.state.set(state);
    this.status.set('live');
  }

  /** The next clue, where the player asks for it themselves. */
  nextClue(): void {
    // In a live game the host brings it.
  }

  protected connect(token: string): void {
    this.subscription = this.connection.watch(token).subscribe((event) => {
      if (event.kind === 'state') {
        this.receive(event.state);
      } else if (event.kind === 'lost') {
        this.status.set('lost');
      } else if (event.kind === 'crowded') {
        this.crowded.set(true);
        this.status.set('lost');
      } else {
        this.end(event.code);
      }
    });
  }

  /** Also for a command that the server refused for the same reason. */
  end(code: Refusal): void {
    if (this.current) {
      this.tokens.forget(this.current.role, this.current.pin, this.current.token);
    }
    this.leave();
    this.ended.set(code);
  }

  reset(): void {
    this.leave();
    this.state.set(null);
    this.found = null;
    this.deadline.set(null);
    this.readingDeadline.set(null);
    this.status.set('connecting');
    this.ended.set(null);
    this.crowded.set(false);
  }

  protected leave(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.current = null;
  }
}
