import { GameState } from '../game/game-state';
import { answer, close, open, page, render } from '../testing/harness';
import { accept, refuse, send, useFakeSockets } from '../testing/live-server';
import { question } from '../testing/questions';

const PIN = '482913';

/** The button itself, where it is on a page. */
const offered = () => page.querySelector('app-language-choice > button[popovertarget]');

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({ revision: ++revision, questionNumber: 1, question: question(), ...next });
}

async function takingPart(role: 'host' | 'player'): Promise<void> {
  localStorage.setItem(`sunquizzed.token.${role}.${PIN}`, 'secret');
  await open(role === 'host' ? `/host/${PIN}` : `/play/${PIN}`);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useFakeSockets();
  revision = 0;
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('A menu to change the language', () => {
  it('names every language, and ticks the one in use', async () => {
    await open('/no/such/page');

    expect(offered()!.textContent!.trim()).toBe('Language');
    const menu = document.getElementById(offered()!.getAttribute('popovertarget')!)!;
    const items = [...menu.querySelectorAll('button')];
    expect(items.map((item) => item.textContent!.trim())).toEqual(['English', 'Svenska']);
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual(['true', null]);
  });

  it('is on the start page', async () => {
    await open('/');
    await answer('GET', '/api/info', { message: 'Hi' });
    expect(offered()).not.toBeNull();
  });

  it.each(['/play', `/play/${PIN}`, `/host/${PIN}`, '/no/such/page'])(
    'is on %s for a stranger',
    async (url) => {
      await open(url);
      expect(offered()).not.toBeNull();
    },
  );

  it('is on the list of quizzes', async () => {
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { quizzes: [] });
    expect(offered()).not.toBeNull();
  });

  it('is on the page of a quiz', async () => {
    await open('/quizzes/q1');
    await answer('GET', '/api/question-types', { questionTypes: [] });
    await answer('GET', '/api/quizzes/q1', { code: 'quiz_not_found' }, 404);
    expect(offered()).not.toBeNull();
  });

  it('is on every screen of a player', async () => {
    await takingPart('player');
    expect(offered(), 'connecting').not.toBeNull();
    await accept();
    const me = { nickname: 'Åsa', points: 0, rank: 1 };
    const screens: [string, Partial<GameState>][] = [
      ['lobby', { state: 'LOBBY', questionNumber: 0, question: undefined, me }],
      ['late', { state: 'QUESTION_OPEN', playing: false, me }],
      ['question', { state: 'QUESTION_OPEN', playing: true, questionNumber: 2, me }],
      ['result', { state: 'QUESTION_CLOSED', questionNumber: 2, me }],
      ['final', { state: 'FINISHED', me }],
    ];
    for (const [name, next] of screens) {
      await state(next);
      expect(offered(), name).not.toBeNull();
    }
  });

  it.each(['player_removed', 'game_not_found'])('is there for a player after %s', async (code) => {
    await takingPart('player');
    await accept();
    await state({ state: 'LOBBY' });
    await refuse(code);
    expect(offered()).not.toBeNull();
  });

  it('is on every screen of a host', async () => {
    await takingPart('host');
    expect(offered(), 'connecting').not.toBeNull();
    await accept();
    for (const name of [
      'LOBBY',
      'QUESTION_OPEN',
      'QUESTION_CLOSED',
      'LEADERBOARD',
      'FINISHED',
    ] as const) {
      await state({ role: 'host', state: name, players: [] });
      expect(offered(), name).not.toBeNull();
    }
  });

  it('is there when the game of a host is gone', async () => {
    await takingPart('host');
    await refuse('game_not_found');
    await render();
    expect(offered()).not.toBeNull();
  });
});
