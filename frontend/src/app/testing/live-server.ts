import { vi } from 'vitest';
import { GameState } from '../game/game-state';
import { render } from './harness';

/**
 * Stands in for the WebSocket of a live game: it speaks as much STOMP as the app needs, and keeps
 * every connection that was made, so that a test can answer it or drop it.
 */
export class FakeSocket {
  static all: FakeSocket[] = [];

  readyState = 0;
  binaryType = '';
  /** The frames the app sent, heartbeats left out. */
  readonly sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: ((event: object) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(data: string): void {
    if (data.trim()) {
      this.sent.push(data);
    }
  }

  close(): void {
    if (this.readyState !== 3) {
      this.readyState = 3;
      this.onclose?.({ code: 1000 });
    }
  }

  receive(frame: string): void {
    this.onmessage?.({ data: `${frame}\0` });
  }

  /** The value of a header of the CONNECT frame. */
  header(name: string): string | undefined {
    const connect = this.sent.find((frame) => frame.startsWith('CONNECT\n'));
    return connect?.match(new RegExp(`^${name}:(.*)$`, 'm'))?.[1];
  }
}

export function useFakeSockets(): void {
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
}

/** The latest connection. */
export const socket = () => FakeSocket.all.at(-1)!;

/** Accepts the latest connection and takes its subscription. */
export async function accept(): Promise<void> {
  const current = socket();
  current.readyState = 1;
  current.onopen!();
  current.receive('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n');
  await render();
}

export async function refuse(code: string): Promise<void> {
  const current = socket();
  current.readyState = 1;
  current.onopen!();
  current.receive(`ERROR\nmessage:${code}\n\n`);
  current.close();
  await render();
}

/** Ends this many connections before they get through, each after the last has been retried. */
export async function neverThrough(tries = 3): Promise<void> {
  vi.useFakeTimers();
  for (let i = 0; i < tries; i++) {
    socket().close();
    await vi.advanceTimersByTimeAsync(2000);
  }
  vi.useRealTimers();
  await render();
}

export async function send(state: Partial<GameState>): Promise<void> {
  const body = {
    revision: 1,
    state: 'LOBBY',
    role: 'player',
    quizTitle: 'Huvudstäder',
    questionNumber: 0,
    questionCount: 2,
    playerCount: 1,
    ...state,
  };
  socket().receive(
    'MESSAGE\nsubscription:sub-0\nmessage-id:1\ndestination:/user/queue/game\n\n' +
      JSON.stringify(body),
  );
  await render();
}
