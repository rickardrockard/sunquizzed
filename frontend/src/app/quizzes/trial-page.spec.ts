import en from '../../../public/i18n/en.json';
import { vi } from 'vitest';
import { GameState } from '../game/game-state';
import {
  answer,
  button,
  close,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  signedIn,
  until,
} from '../testing/harness';
import { accept, neverThrough, send, socket, useFakeSockets } from '../testing/live-server';
import { question } from '../testing/questions';

const PIN = '482913';
const KEY = `sunquizzed.token.host.${PIN}`;
const CREATED = { pin: PIN, token: 'host-token', playerToken: 'player-token' };

const left = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
let revision = 0;

async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    role: 'host',
    trial: true,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: question(),
    players: [],
    answers: { received: 0, expected: 1 },
    ...next,
  });
}

async function trying(): Promise<void> {
  await open('/quizzes/q1/try');
  await until(() => request('POST', '/api/games').flush(CREATED, { status: 201, statusText: '' }));
  await answer('POST', `/api/games/${PIN}/advance`, null, 204);
}

const frame = (title: string) => page.querySelector<HTMLIFrameElement>(`iframe[title="${title}"]`);
const status = () => page.querySelector('[role="status"]')!.textContent!.trim();

function smallScreen(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width: 63'),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useFakeSockets();
  left.mockClear();
  vi.stubGlobal('fetch', left);
  revision = 0;
  signedIn({ username: 'kim' });
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('Trying a quiz', () => {
  it('shows both screens of a game that has started, with tokens for this tab only', async () => {
    await trying();

    expect(frame('Big screen')!.getAttribute('src')).toBe(`/host/${PIN}`);
    expect(frame('Phone')!.getAttribute('src')).toBe(`/play/${PIN}`);
    expect(sessionStorage.getItem(KEY)).toBe('host-token');
    expect(sessionStorage.getItem(`sunquizzed.token.player.${PIN}`)).toBe('player-token');
    expect(localStorage.length).toBe(0);
  });

  it('on a small screen shows one at a time, and says when the other one waits', async () => {
    smallScreen();
    await trying();
    await accept();
    await state({});
    const waits = () =>
      [...page.querySelectorAll('.switch button')]
        .filter((each) => each.querySelector('.waits:not(.unseen)'))
        .map((each) => each.textContent!.replace(/\s+/g, ' ').trim());
    const hidden = (title: string) =>
      frame(title)!.closest('section')!.classList.contains('hidden');

    // The phone is shown first, and is the one to answer on.
    expect([hidden('Phone'), hidden('Big screen')]).toEqual([false, true]);
    expect(waits()).toEqual([]);

    await state({ state: 'QUESTION_CLOSED', answers: { received: 1, expected: 1 } });
    expect(waits()).toEqual(['Big screen waits for you']);
    expect(hidden('Phone')).toBe(false);

    page.querySelectorAll<HTMLButtonElement>('.switch button')[0].click();
    await render();
    expect(hidden('Big screen')).toBe(false);
    expect(waits()).toEqual([]);
  });

  it('ends the game and forgets the tokens when the page is left', async () => {
    await trying();
    await accept();
    await state({});

    window.dispatchEvent(new Event('pagehide'));
    await render();

    expect(left).toHaveBeenCalledExactlyOnceWith(
      `/api/games/${PIN}/finish`,
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );
    expect(sessionStorage.length).toBe(0);
    expect(page.querySelector('iframe')).toBeNull();
  });

  it('offers to start over after the last question', async () => {
    await trying();
    await accept();
    await state({ state: 'FINISHED', question: undefined, leaderboard: [] });

    expect(status()).toBe('That was the last question.');
    await press('Start over');
    // Nothing to end: the game is over.
    expect(left).not.toHaveBeenCalled();
    request('POST', '/api/games').flush(
      { ...CREATED, pin: '111111' },
      { status: 201, statusText: '' },
    );
    await answer('POST', '/api/games/111111/advance', null, 204);
    expect(frame('Phone')!.getAttribute('src')).toBe('/play/111111');
    expect(socket().url).toContain('/api/live');
  });

  it('says that the live connection is stopped instead of showing two screens that wait', async () => {
    await trying();
    await neverThrough();
    // Not while nothing else is answered either: then the server is away.
    await loseConnection('GET', '/api/info');
    expect(page.textContent).not.toContain(en.game.blocked);
    await neverThrough(1);
    await answer('GET', '/api/info', { version: '1.0.0' });

    expect(page.textContent).toContain(en.game.blockedHost);
    expect(page.querySelector('app-connection-status a')).not.toBeNull();
    expect(page.querySelector('iframe')).toBeNull();
  });

  it('says why a trial could not be opened, and tries again when asked', async () => {
    await open('/quizzes/q1/try');
    await until(() =>
      request('POST', '/api/games').flush(
        { code: 'quiz_not_playable' },
        { status: 409, statusText: '' },
      ),
    );

    expect(page.querySelector('[role="alert"]')).not.toBeNull();
    expect(page.querySelector('iframe')).toBeNull();
    expect(button('Start over').getAttribute('aria-disabled')).toBe('false');
  });

  it('has no players to list, nobody to invite and no way out inside the big screen', async () => {
    sessionStorage.setItem(KEY, 'host-token');
    await open(`/host/${PIN}`);
    await accept();
    await state({});

    const buttons = () => [...page.querySelectorAll('button')].map((b) => b.textContent!.trim());
    await until(() => expect(buttons()).toContain('End question now'));
    expect(buttons()).not.toContain('Players');
    expect(buttons()).not.toContain('End game');
    expect(page.querySelector('.join-at')!.classList).toContain('unseen');

    await state({ state: 'FINISHED', question: undefined, leaderboard: [] });
    expect(page.querySelector('footer a')).toBeNull();
  });

  it('offers no other game on the phone at the end', async () => {
    sessionStorage.setItem(`sunquizzed.token.player.${PIN}`, 'player-token');
    await open(`/play/${PIN}`);
    await accept();
    await send({
      revision: 1,
      trial: true,
      state: 'FINISHED',
      me: { nickname: 'Kim', points: 0, rank: 1 },
      leaderboard: [],
    });
    await render();

    expect(page.querySelector('app-player-final')).not.toBeNull();
    expect(page.querySelector('a[href="/play"]')).toBeNull();
  });

  it('is opened from the list of quizzes', async () => {
    await open('/quizzes');
    await until(() =>
      request('GET', '/api/quizzes').flush({
        quizzes: [
          {
            id: 'q1',
            title: 'Rivers',
            version: 2,
            updatedAt: '2026-12-01T10:00:00Z',
            questionCount: 1,
          },
        ],
      }),
    );

    await press('Try: “Rivers”');
    await until(() =>
      request('POST', '/api/games').flush(CREATED, { status: 201, statusText: '' }),
    );
    await answer('POST', `/api/games/${PIN}/advance`, null, 204);
    expect(frame('Phone')).not.toBeNull();
  });
});

describe('Trying a quiz with an info page', () => {
  it('says on a small screen that the big screen waits on a page', async () => {
    smallScreen();
    await trying();
    await accept();

    await state({ state: 'PAGE', questionNumber: 0, question: undefined });

    const waiting = [...page.querySelectorAll('.switch button')].filter((each) =>
      each.querySelector('.waits:not(.unseen)'),
    );
    expect(waiting.map((each) => each.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Big screen waits for you',
    ]);
  });
});
