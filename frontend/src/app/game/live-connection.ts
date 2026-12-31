import { HttpClient } from '@angular/common/http';
import { DOCUMENT, Service, inject, signal } from '@angular/core';
import { Client, ReconnectionTimeMode, TickerStrategy } from '@stomp/stompjs';
import { Observable } from 'rxjs';
import { GameState } from './game-state';

/** Why a token no longer gives access. It is of no further use. */
export type Refusal = 'game_not_found' | 'player_removed';

export type LiveEvent =
  | { kind: 'state'; state: GameState }
  /** No connection now; another attempt follows by itself. */
  | { kind: 'lost' }
  /** The last event: nothing is tried again. */
  | { kind: 'refused'; code: Refusal }
  /**
   * The last event too: the token has as many connections as it may have. It is still good, and
   * the user decides when to try again.
   */
  | { kind: 'crowded' };

const HEARTBEAT = 5000;
/** Silence longer than this means that a heartbeat is overdue. */
const STALE = HEARTBEAT * 1.5;
/**
 * How long an attempt may take, and the longest pause between two. Both are short: after an outage
 * that nothing announced, they are what the game is missed for, and a question lasts seconds.
 */
const ATTEMPT = 4000;
const PAUSE = 2000;
/** So many failed tries, without one that got through, before asking what is wrong. */
const TRIES = 3;

/** What a proxy in front of the app must do. */
export const PROXY_GUIDE =
  'https://github.com/rickardrockard/sunquizzed/blob/main/docs/going-online.md#8-the-reverse-proxy';

/**
 * The WebSocket at `/api/live` (docs/adr/0008-live-protocol.md): one connection for each
 * subscriber, which gets the whole state of its participant on connecting and after each change.
 */
@Service()
export class LiveConnection {
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView!;
  private readonly http = inject(HttpClient);

  /**
   * No connection has ever got through in this page, several tries have failed, and an ordinary
   * request is answered: something on the way, such as a proxy, does not pass WebSocket on.
   */
  readonly blocked = signal(false);
  private through = false;
  private failures = 0;
  private asking = false;

  /** Whether a connection can be opened from here now. It is closed again at once. */
  test(): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new WebSocket(this.url(), ['v12.stomp']);
      const answer = (works: boolean) => {
        clearTimeout(limit);
        socket.onopen = socket.onclose = null;
        socket.close();
        resolve(works);
      };
      const limit = setTimeout(() => answer(false), ATTEMPT);
      socket.onopen = () => answer(true);
      socket.onclose = () => answer(false);
    });
  }

  /** Connects until unsubscribed. */
  watch(token: string): Observable<LiveEvent> {
    return new Observable((subscriber) => {
      let revision = 0;
      let heard = 0;
      let client: Client;

      const connect = () => {
        const next = new Client({
          brokerURL: this.url(),
          connectHeaders: { passcode: token },
          heartbeatIncoming: HEARTBEAT,
          heartbeatOutgoing: HEARTBEAT,
          // A worker's timer is not slowed down in a tab that is out of sight, which the server
          // would take for a lost connection.
          heartbeatStrategy: TickerStrategy.Worker,
          reconnectDelay: 500,
          maxReconnectDelay: PAUSE,
          reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
          connectionTimeout: ATTEMPT,
          // A dead network never completes a closing handshake: do not wait for it.
          discardWebsocketOnCommFailure: true,
        });
        const hear = () => (heard = Date.now());
        next.onHeartbeatReceived = hear;
        next.onConnect = () => {
          this.passed();
          hear();
          next.subscribe('/user/queue/game', (message) => {
            hear();
            const state = parse(message.body);
            // Each state replaces the last; an older one is out of date.
            if (next === client && state && state.revision >= revision) {
              revision = state.revision;
              subscriber.next({ kind: 'state', state });
            }
          });
        };
        next.onStompError = (frame) => {
          this.passed();
          const code = frame.headers['message'];
          // After any other refusal the server closes the connection, and another is made.
          const last: LiveEvent | null =
            code === 'game_not_found' || code === 'player_removed'
              ? { kind: 'refused', code }
              : code === 'too_many_connections'
                ? { kind: 'crowded' }
                : null;
          if (next === client && last) {
            void next.deactivate();
            subscriber.next(last);
            subscriber.complete();
          }
        };
        next.onWebSocketClose = () => {
          if (next === client) {
            this.failed();
            subscriber.next({ kind: 'lost' });
          }
        };
        client = next;
        next.activate();
      };

      /** Gives up what there is and tries again now, without waiting for it to time out. */
      const restart = () => {
        const old = client;
        subscriber.next({ kind: 'lost' });
        connect();
        void old.deactivate({ force: true });
      };
      // The browser knows before the heartbeats do.
      const offline = () => client.forceDisconnect();
      // A phone that wakes may hold a connection that died while it slept.
      const shown = () => {
        const away = !client.connected || Date.now() - heard > STALE;
        if (this.document.visibilityState !== 'hidden' && away) {
          restart();
        }
      };
      this.window.addEventListener('offline', offline);
      this.window.addEventListener('online', restart);
      this.document.addEventListener('visibilitychange', shown);
      connect();
      return () => {
        this.window.removeEventListener('offline', offline);
        this.window.removeEventListener('online', restart);
        this.document.removeEventListener('visibilitychange', shown);
        void client.deactivate();
      };
    });
  }

  private url(): string {
    return `${this.window.location.origin.replace(/^http/, 'ws')}/api/live`;
  }

  private passed(): void {
    this.through = true;
    this.blocked.set(false);
  }

  /** Each failure after the first few asks anew: the server may have gone since. */
  private failed(): void {
    if (this.through || ++this.failures < TRIES || this.asking) {
      return;
    }
    this.asking = true;
    const answered = (ordinary: boolean) => {
      this.asking = false;
      this.blocked.set(ordinary && !this.through);
    };
    this.http.get('/api/info', { timeout: ATTEMPT }).subscribe({
      next: () => answered(true),
      error: () => answered(false),
    });
  }
}

function parse(body: string): GameState | null {
  try {
    const state = JSON.parse(body) as GameState | null;
    return typeof state?.revision === 'number' && typeof state.state === 'string' ? state : null;
  } catch {
    return null;
  }
}
