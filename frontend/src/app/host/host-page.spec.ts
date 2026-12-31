import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import jsQR from 'jsqr';
import en from '../../../public/i18n/en.json';
import hostTexts from './texts.en.json';
import editorTexts from '../quizzes/texts.en.json';
import {
  answer,
  button,
  close,
  filled,
  open,
  page,
  press,
  render,
  request,
  until,
} from '../testing/harness';
import { accept, neverThrough, refuse, send, socket, useFakeSockets } from '../testing/live-server';
import { choices, question } from '../testing/questions';
import { joinAddress } from './address';
import { HOLD } from './host-game';

const PIN = '482913';
const QUESTION = question();
const TOKEN_KEY = `sunquizzed.token.host.${PIN}`;
const ADVANCE = `/api/games/${PIN}/advance`;
const anna = { id: 'p1', nickname: 'Anna', connected: true };
const bo = { id: 'p2', nickname: 'Bo', connected: false };

const heading = () => page.querySelector('h1')?.textContent?.trim();
const names = () =>
  [...page.querySelectorAll('.players li:not(.removed) .nickname')].map((n) => n.textContent);
const PUBLIC = 'https://quiz.example.com';

/** What a camera reads in the drawn QR code, taking the path to be the dark squares. */
function scanned(): string | undefined {
  const svg = page.querySelector('app-qr-code svg')!;
  const squares = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
  const scale = 4;
  const size = squares * scale;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  const path = svg.querySelector('path')!.getAttribute('d')!;
  for (const [, left, top] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    for (let y = Number(top) * scale; y < (Number(top) + 1) * scale; y++) {
      for (let x = Number(left) * scale; x < (Number(left) + 1) * scale; x++) {
        pixels.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
      }
    }
  }
  return jsQR(pixels, size, size, { inversionAttempts: 'dontInvert' })?.data;
}

async function lobby(players = [anna, bo], publicUrl: string | null = PUBLIC) {
  localStorage.setItem(TOKEN_KEY, 'host-token');
  await open(`/host/${PIN}`);
  await accept();
  const configured = publicUrl ?? undefined;
  await send({ role: 'host', players, playerCount: players.length, publicUrl: configured });
}

beforeAll(() => {
  // jsdom has the element but not its methods. What a browser does with them, the focus and
  // Escape, is tested in e2e/.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  localStorage.clear();
  useFakeSockets();
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('Host lobby', () => {
  it('locks and unlocks the game, and says what the server says', async () => {
    await lobby();
    const sign = () => page.querySelector('.join .locked:not(.unseen)')?.textContent!.trim() ?? '';
    const lock = () => page.querySelector<HTMLButtonElement>('button.lock')!;
    const named = () => lock().querySelector('.names > span:not(.unseen)')!.textContent!.trim();
    expect(named()).toBe(hostTexts.host.lock);

    lock().click();
    lock().click();
    const sent = request('PUT', `/api/games/${PIN}/lock`);
    expect(sent.request.body).toEqual({ locked: true });
    sent.flush(null);
    expect(sign()).toBe('');

    await send({ revision: 2, role: 'host', players: [anna], publicUrl: PUBLIC, locked: true });
    expect(sign()).toBe(hostTexts.host.locked);
    expect(named()).toBe(hostTexts.host.unlock);
    // Starting the game is the one main thing to do here.
    expect(lock().classList).not.toContain('primary');

    lock().click();
    expect(request('PUT', `/api/games/${PIN}/lock`).request.body).toEqual({ locked: false });
  });

  it('shows where to go, the PIN, a QR code and who has joined, in the order they joined', async () => {
    await lobby();

    expect(socket().header('passcode')).toBe('host-token');
    expect(page.textContent).toContain('quiz.example.com');
    expect(page.textContent).toContain('482 913');
    expect(page.querySelector('svg[role=img]')?.getAttribute('aria-label')).toBe(en.host.qr);
    expect(page.textContent).toContain(filled(hostTexts.host.joined, { count: 2 }));
    expect(names()).toEqual(['Anna', 'Bo']);
    expect(page.querySelector('[data-player=p2]')?.textContent).toContain(
      hostTexts.host.notConnected,
    );
    expect(page.textContent).not.toContain(hostTexts.host.unreachable);
  });

  it('warns when other devices cannot reach the address', async () => {
    // The tests are served from localhost.
    await lobby([anna], null);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(hostTexts.host.unreachable);
  });

  it('cannot start without players, and says why', async () => {
    await lobby([]);
    const start = button(hostTexts.host.start);

    expect(start.getAttribute('aria-disabled')).toBe('true');
    const reason = page.querySelector(`#${start.getAttribute('aria-describedby')}`);
    expect(reason?.textContent).toContain(en.errors.no_players);
    await press(hostTexts.host.start);
    // And nothing is sent: close() checks that no request is left over.
  });

  it('starts the game and moves on when the state says so', async () => {
    await lobby();

    await press(hostTexts.host.start);
    const sent = request('POST', ADVANCE);
    expect(sent.request.body).toEqual({ state: 'LOBBY', questionNumber: 0 });
    expect(sent.request.headers.get('Game-Token')).toBe('host-token');
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await send({
      revision: 2,
      role: 'host',
      state: 'QUESTION_OPEN',
      questionNumber: 1,
      question: QUESTION,
      players: [anna],
    });

    await until(() => expect(page.querySelector('.d-words')?.textContent).toBe('Capitals?'));
  });

  it.each([
    ['no_players', 409, en.errors.no_players],
    ['not_allowed', 403, en.errors.not_allowed],
  ])('shows the refusal %s', async (code, status, text) => {
    await lobby();

    await press(hostTexts.host.start);
    await answer('POST', ADVANCE, { code }, status);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(text);
  });

  it('says nothing when the game has already moved on', async () => {
    await lobby();

    await press(hostTexts.host.start);
    await answer('POST', ADVANCE, { code: 'game_moved_on' }, 409);

    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('has the public address and the PIN in the QR code', async () => {
    await lobby();

    expect(scanned()).toBe(`${PUBLIC}/play/${PIN}`);
  });

  it('has the address of the page in the QR code when none is configured', async () => {
    await lobby([anna], null);

    expect(scanned()).toBe(`${location.origin}/play/${PIN}`);
  });

  it('says once that no one has joined', async () => {
    await lobby([]);

    expect(page.querySelector('h2')?.textContent?.trim()).toBe(hostTexts.host.empty);
    expect(page.textContent?.split(hostTexts.host.empty).length).toBe(2);
  });

  it('keeps the row of a removed player for a moment, so that no other moves up', async () => {
    const cy = { id: 'p3', nickname: 'Cy', connected: true };
    await lobby([anna, bo, cy]);
    const rows = () =>
      [...page.querySelectorAll('[data-player]')].map((row) => row.getAttribute('data-player'));
    const remove = filled(hostTexts.host.remove, { name: 'Bo' });
    button(remove).focus();
    await press(remove);
    vi.useFakeTimers();
    const sent = request('DELETE', `/api/games/${PIN}/players/p2`);
    expect(sent.request.headers.get('Game-Token')).toBe('host-token');
    sent.flush(null, { status: 204, statusText: 'No Content' });
    vi.useRealTimers();
    await send({ revision: 2, role: 'host', players: [anna, cy], publicUrl: PUBLIC });

    expect(rows()).toEqual(['p1', 'p2', 'p3']);
    expect(page.querySelector('[data-player=p2]')?.textContent).toContain(hostTexts.host.removed);
    expect(page.textContent).toContain(filled(hostTexts.host.joined, { count: 2 }));
    const again = button(filled(hostTexts.host.removedName, { name: 'Bo' }));
    expect(again.getAttribute('aria-disabled')).toBe('true');
    // A second press does nothing: close() checks that nothing more was sent.
    again.click();
    await render();
  });

  it('drops a removed row later, and moves the focus on in the list', async () => {
    await lobby();
    const remove = filled(hostTexts.host.remove, { name: 'Bo' });
    button(remove).focus();
    await press(remove);
    vi.useFakeTimers();
    request('DELETE', `/api/games/${PIN}/players/p2`).flush(null, {
      status: 204,
      statusText: 'No Content',
    });

    await vi.advanceTimersByTimeAsync(HOLD);
    vi.useRealTimers();
    await render();

    expect(page.querySelector('[data-player=p2]')?.classList).not.toContain('removed');
    await send({ revision: 2, role: 'host', players: [anna], publicUrl: PUBLIC });
    expect(names()).toEqual(['Anna']);
  });

  it('keeps a removed row while the pointer is over the list', async () => {
    await lobby();
    const roll = page.querySelector('.roll')!;
    roll.dispatchEvent(new Event('pointermove'));
    await press(filled(hostTexts.host.remove, { name: 'Bo' }));
    vi.useFakeTimers();
    request('DELETE', `/api/games/${PIN}/players/p2`).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await vi.advanceTimersByTimeAsync(HOLD);
    vi.useRealTimers();
    await render();
    expect(page.querySelector('[data-player=p2]')?.classList).toContain('removed');

    roll.dispatchEvent(new Event('pointerleave'));
    await render();
    expect(page.querySelector('[data-player=p2]')?.classList).not.toContain('removed');
  });

  it('gives the row back when the removal fails', async () => {
    await lobby();
    const remove = filled(hostTexts.host.remove, { name: 'Bo' });

    await press(remove);
    await answer('DELETE', `/api/games/${PIN}/players/p2`, { code: 'internal_error' }, 500);

    expect(button(remove).getAttribute('aria-disabled')).toBe('false');
    expect(page.querySelector('[role=alert]')?.textContent).toContain(en.errors.internal_error);
  });

  it('forgets a game that a command finds to be gone', async () => {
    await lobby();

    await press(hostTexts.host.start);
    await answer('POST', ADVANCE, { code: 'game_not_found' }, 404);

    expect(heading()).toBe(hostTexts.host.gone.title);
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('does not tell anyone to type an address that only this computer has', async () => {
    await lobby([anna], null);

    await press(hostTexts.host.phone);

    const dialog = page.querySelector('dialog')!;
    expect(dialog.textContent).toContain(hostTexts.host.phoneAddressLocal);
    expect(dialog.textContent).not.toContain(location.origin);
    await press(en.app.close);
  });

  it('shows the help for phones, with the whole address', async () => {
    await lobby();

    await press(hostTexts.host.phone);

    const dialog = page.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain(filled(hostTexts.host.phoneAddress, { url: PUBLIC }));
    await press(en.app.close);
    expect(page.querySelector('dialog')).toBeNull();
  });

  it('asks before it ends the game', async () => {
    await lobby();

    await press(hostTexts.host.end);
    await press(hostTexts.host.endConfirm.keep);
    await press(hostTexts.host.end);
    await press(hostTexts.host.endConfirm.yes);
    await answer('POST', `/api/games/${PIN}/finish`, null, 204);
    await send({ revision: 2, role: 'host', state: 'FINISHED', players: [anna] });

    expect(heading()).toBe(en.final.over);
  });

  it('says that the connection is lost, and keeps what it showed', async () => {
    await lobby();

    socket().close();
    await render();

    expect(page.textContent).toContain(en.game.lost);
    expect(page.textContent).toContain('482 913');
  });

  it('forgets a game that is gone, and says so', async () => {
    localStorage.setItem(TOKEN_KEY, 'old');
    await open(`/host/${PIN}`);

    await refuse('game_not_found');

    expect(heading()).toBe(hostTexts.host.gone.title);
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('tells a browser that does not host the game', async () => {
    await open(`/host/${PIN}`);

    expect(heading()).toBe(hostTexts.host.notHost.title);
  });
});

describe('Starting a game from a quiz', () => {
  const summary = { id: 'q1', title: 'Djur', version: 1, updatedAt: '2026-12-27T10:00:00Z' };
  const start = filled(en.quizzes.startNamed, summary);
  const listed = (questionCount: number) =>
    answer('GET', '/api/quizzes', { quizzes: [{ ...summary, questionCount }] });

  it('opens the game and keeps the proof of being its host', async () => {
    await open('/quizzes');
    await listed(2);

    await press(start);
    const sent = request('POST', '/api/games');
    expect(sent.request.body).toEqual({ quizId: 'q1' });
    sent.flush({ pin: PIN, token: 'host-token' }, { status: 201, statusText: 'Created' });

    await until(() => expect(TestBed.inject(Router).url).toBe(`/host/${PIN}`));
    expect(localStorage.getItem(TOKEN_KEY)).toBe('host-token');
  });

  it('cannot start a quiz without questions, and says why', async () => {
    await open('/quizzes');
    await listed(0);

    expect(button(start).getAttribute('aria-disabled')).toBe('true');
    expect(page.textContent).toContain(en.quizzes.startNeedsQuestion);
    await press(start);
  });

  it('says when the quiz cannot be played', async () => {
    await open('/quizzes');
    await listed(2);

    await press(start);
    await answer('POST', '/api/games', { code: 'quiz_not_playable' }, 409);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(en.errors.quiz_not_playable);
  });
});

describe('Starting a game from the editor', () => {
  const quiz = (questions: object[]) => ({
    id: 'q1',
    title: 'Djur',
    version: 1,
    updatedAt: '2026-12-27T10:00:00Z',
    timing: 'speed',
    questions,
  });
  const question = {
    id: 'a',
    design: choices('Katt?', ['Ja', 'Nej']),
    timeLimitSeconds: 20,
    readingTimeSeconds: 3,
    maxPoints: 1000,
  };
  const opened = async (questions: object[]) => {
    await open('/quizzes/q1');
    await answer('GET', '/api/quizzes/q1', quiz(questions));
  };

  it('opens the game', async () => {
    await opened([question]);

    await press(editorTexts.editor.start);
    await answer('POST', '/api/games', { pin: PIN, token: 'host-token' }, 201);

    await until(() => expect(TestBed.inject(Router).url).toBe(`/host/${PIN}`));
    expect(localStorage.getItem(TOKEN_KEY)).toBe('host-token');
  });

  it('says why a quiz without questions cannot be played, and sends nothing', async () => {
    await opened([]);
    const start = button(editorTexts.editor.start);

    expect(start.getAttribute('aria-disabled')).toBe('true');
    const reason = page.querySelector(`#${start.getAttribute('aria-describedby')}`);
    expect(reason?.textContent).toContain(editorTexts.editor.startNeedsQuestion);
    await press(editorTexts.editor.start);
  });
});

describe('joinAddress', () => {
  it.each([
    'http://localhost:8090',
    'http://app.localhost',
    'http://127.0.0.1:8090',
    'http://[::1]:8090',
    'http://0.0.0.0:8090',
  ])('knows that %s cannot be reached from another device', (origin) => {
    expect(joinAddress(undefined, origin).localOnly).toBe(true);
  });

  it.each(['http://192.168.1.20:8090', 'https://quiz.example.com', 'http://127.example.com'])(
    'takes %s to be reachable',
    (origin) => {
      expect(joinAddress(undefined, origin).localOnly).toBe(false);
    },
  );

  it('prefers the configured public address to the one the page is on', () => {
    const address = joinAddress(PUBLIC, 'http://localhost:8090');

    expect([address.host, address.localOnly]).toEqual(['quiz.example.com', false]);
  });
});

describe('A live connection that never gets through', () => {
  const guide = () => page.querySelector<HTMLAnchorElement>('app-connection-status a');

  it('is said to be stopped, with the way to the guide, until one gets through', async () => {
    localStorage.setItem(TOKEN_KEY, 'host-token');
    await open(`/host/${PIN}`);
    await neverThrough(2);
    expect(page.textContent).toContain(en.game.lost);
    expect(page.textContent).not.toContain(en.game.blocked);

    await neverThrough(1);
    await answer('GET', '/api/info', { version: '1.0.0' });

    expect(page.textContent).toContain(en.game.blocked);
    expect(page.textContent).toContain(en.game.blockedHost);
    expect(page.textContent).not.toContain(en.game.lost);
    expect(guide()!.textContent!.trim()).toBe(en.game.blockedGuide);
    expect(guide()!.href).toContain('/docs/going-online.md#8-the-reverse-proxy');

    await accept();
    await send({ role: 'host', players: [], playerCount: 0 });
    expect(page.textContent).not.toContain(en.game.blocked);
  });

  it('is not what a connection that worked and was lost is called', async () => {
    await lobby();
    await neverThrough(5);

    expect(page.textContent).toContain(en.game.lost);
    expect(page.textContent).not.toContain(en.game.blocked);
  });
});
