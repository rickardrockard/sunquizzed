import { vi } from 'vitest';
import { open, page, render, request, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { COUNTRIES, useFakeCanvas } from '../../testing/map';
import { GameState } from '../game-state';
import { GLANCE } from '../settle';
import { Design } from './design';

const PIN = '482913';
const ANSWERS = `/api/games/${PIN}/answers`;

const design: Design = {
  rows: [
    [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Where is Large?' }] }],
    [
      {
        id: 'a2',
        blocks: [
          {
            id: 'm',
            block: 'map',
            view: { west: -180, south: -60, east: 180, north: 80 },
            layers: ['borders'],
          },
        ],
      },
    ],
  ],
  asks: [{ id: 'k1', do: 'pin', blocks: ['m'] }],
};

let revision = 0;
/** Time skipped, so that what has just appeared has been there long enough to press. */
let skipped = 0;

async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: { design, timing: 'none', maxPoints: 1 },
    playing: true,
    playerCount: 2,
    me: { nickname: 'Åsa', points: 0, rank: 1 },
    ...next,
  });
  skipped += GLANCE;
}

async function taking(role: 'player' | 'host', next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(`sunquizzed.token.${role}.${PIN}`, 'secret');
  await open(`/${role === 'host' ? 'host' : 'play'}/${PIN}`);
  await accept();
  await state({ role, ...next });
}

/** The server's answers for the map's files, once they are asked for. */
async function sendMap(): Promise<void> {
  let asked = false;
  await until(() => {
    if (!asked) {
      request('GET', '/api/info').flush({ message: 'x', mapVersion: 'v1' });
      asked = true;
    }
  });
  await render();
  await until(() => request('GET', '/api/map/v1/countries.json').flush(COUNTRIES));
  await until(() => expect(page.querySelector('app-map canvas')).not.toBeNull());
  await render();
}

const canvas = () => page.querySelector<HTMLCanvasElement>('app-map canvas')!;
const sendButton = () => page.querySelector<HTMLButtonElement>('.bar .button.big')!;
const words = () => page.textContent!.replace(/\s+/g, ' ');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useFakeSockets();
  useFakeCanvas();
  revision = 0;
  skipped = 0;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + skipped);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a map in a game', () => {
  it('lets a player place a pin and send it with the button', async () => {
    await taking('player');
    await sendMap();
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    expect(words()).toContain('Place your pin on the map');

    canvas().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await render();
    expect(sendButton().textContent).toContain('Send answer');
    skipped += GLANCE;
    sendButton().click();

    const { body } = request('POST', ANSWERS).request;
    expect(body.questionNumber).toBe(1);
    expect(body.answer.k1.lon).toBeCloseTo(0, 5);
    expect(Object.keys(body.answer.k1)).toEqual(['lon', 'lat']);
  });

  it('shows a player what was right once closed', async () => {
    await taking('player', {
      state: 'QUESTION_CLOSED',
      answer: { k1: { lat: 0, lon: 0 } },
      solution: { k1: { area: 'AA' } },
      result: { share: 1, points: 1 },
    });
    await sendMap();
    await until(() => expect(words()).toContain('Right answer: Large'));
    expect(page.querySelector('.bar .button.big')).toBeNull();
  });

  it('shows on the big screen how many were right', async () => {
    await taking('host', {
      state: 'QUESTION_CLOSED',
      solution: { k1: { area: 'AA' } },
      answers: {
        received: 2,
        expected: 2,
        given: {
          k1: [
            { answer: { lat: 1, lon: 1 }, nickname: 'Nils', share: 1 },
            { answer: { lat: 50, lon: 50 }, nickname: 'Moa', share: 0 },
          ],
        },
      },
    });
    await sendMap();
    await until(() => expect(words()).toContain('1 of 2 were right'));
  });
});
