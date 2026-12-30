import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

const MULTIPLE_CHOICE = '0d7835a3-52f2-4291-9a76-09498e903d3f';

export interface TestGame {
  pin: string;
  host: string;
  /** Removes the quiz that the game was made of. The game itself ends on its own. */
  remove(): Promise<void>;
}

export async function createGame(request: APIRequestContext): Promise<TestGame> {
  const created = await request.post('/api/quizzes', { data: { title: `E2E ${randomUUID()}` } });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const added = await request.post(`/api/quizzes/${id}/questions?version=1`, {
    data: {
      id: randomUUID(),
      typeId: MULTIPLE_CHOICE,
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      content: [{ text: 'E2E?' }],
      input: {
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
      },
      scoring: { correct: ['a'] },
    },
  });
  expect(added.status()).toBe(201);
  const game = await request.post('/api/games', { data: { quizId: id } });
  expect(game.status()).toBe(201);
  const { pin, token } = await game.json();
  return {
    pin,
    host: token,
    async remove() {
      const quiz = await (await request.get(`/api/quizzes/${id}`)).json();
      const deleted = await request.delete(`/api/quizzes/${id}?version=${quiz.version}`);
      expect(deleted.status()).toBe(204);
    },
  };
}

export async function join(request: APIRequestContext, pin: string, nickname: string) {
  const response = await request.post(`/api/games/${pin}/players`, {
    data: { joinId: randomUUID(), nickname },
  });
  expect(response.status()).toBe(201);
}

/**
 * Connects from the page, as the app will: to the page's own origin, `wss` if the page is `https`.
 * Without heartbeats, so that nothing but states passes. Resolves with the first state.
 */
export function subscribe(page: Page, token: string, path = '/api/live') {
  return page.evaluate(
    ([passcode, path]) =>
      new Promise<{ url: string; state: { role: string; state: string; playerCount?: number } }>(
        (resolve, reject) => {
          const url = `${location.origin.replace(/^http/, 'ws')}${path}`;
          const socket = new WebSocket(url);
          const live = window as unknown as { states: unknown[]; socket: WebSocket };
          live.states = [];
          live.socket = socket;
          socket.onopen = () =>
            socket.send(
              `CONNECT\naccept-version:1.2\nhost:x\nheart-beat:0,0\npasscode:${passcode}\n\n\0`,
            );
          socket.onmessage = ({ data }) => {
            const [head, body] = (data as string).split('\n\n');
            if (head.startsWith('CONNECTED')) {
              socket.send('SUBSCRIBE\nid:0\ndestination:/user/queue/game\n\n\0');
            } else if (head.startsWith('MESSAGE')) {
              const state = JSON.parse(body.replace(/\0$/, ''));
              live.states.push(state);
              resolve({ url, state });
            } else {
              reject(new Error(data as string));
            }
          };
          socket.onclose = (event) => reject(new Error(`closed with ${event.code}`));
        },
      ),
    [token, path],
  );
}
