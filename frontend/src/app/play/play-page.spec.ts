import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import en from '../../../public/i18n/en.json';
import sv from '../../../public/i18n/sv.json';
import {
  answer,
  close,
  filled,
  open,
  page,
  press,
  render,
  request,
  type,
} from '../testing/harness';
import {
  FakeSocket,
  accept,
  refuse,
  send,
  socket,
  useFakeSockets,
  neverThrough,
} from '../testing/live-server';

const PIN = '482913';
const TOKEN_KEY = `sunquizzed.token.player.${PIN}`;
const JOIN = `/api/games/${PIN}/players`;
const me = { nickname: 'Åsa', points: 0, rank: 1 };

const heading = () => page.querySelector('h1')?.textContent?.trim();
const welcome = () => filled(en.player.lobby.title, { name: me.nickname });
const submit = async () => {
  page.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
  await render();
};
const describedBy = (field: string) =>
  (page.querySelector(`#${field}`)!.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => (id ? page.querySelector(`#${id}`)?.textContent?.trim() : ''))
    .join(' ');
const url = () => TestBed.inject(Router).url;

async function fillIn(pin: string | null, nickname: string): Promise<void> {
  if (pin !== null) {
    await type('#pin', pin);
  }
  await type('#nickname', nickname);
}

/** Sends the form and takes the request it made. */
async function attempt(): Promise<TestRequest> {
  await submit();
  return request('POST', JOIN);
}

const joinId = (sent: TestRequest): string => sent.request.body.joinId;

async function lose(sent: TestRequest): Promise<void> {
  sent.error(new ProgressEvent('error'));
  await render();
}

async function joinedAndWaiting(): Promise<void> {
  await open(`/play/${PIN}`);
  await fillIn(null, 'Åsa');
  await submit();
  await answer('POST', JOIN, { token: 'secret' }, 201);
  await accept();
  await send({ me, playerCount: 3 });
}

beforeEach(() => {
  localStorage.clear();
  useFakeSockets();
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('Start page', () => {
  it('takes a PIN typed with spaces to the page of that game', async () => {
    await open('/');
    await answer('GET', '/api/info', { message: 'Hi' });

    await type('#pin', ' 482 913 ');
    await submit();

    expect(url()).toBe(`/play/${PIN}`);
    expect(page.querySelector<HTMLInputElement>('#pin')!.value).toBe('482 913');
  });

  it('says what a PIN is when it is not one', async () => {
    await open('/');
    await answer('GET', '/api/info', { message: 'Hi' });

    await type('#pin', '4829');
    await submit();

    expect(url()).toBe('/');
    expect(describedBy('pin')).toContain(en.join.pinDigits);
    expect(document.activeElement?.id).toBe('pin');
  });
});

describe('Joining', () => {
  it('joins, connects with the token and waits for the start', async () => {
    await open('/play');
    await fillIn('482 913', ' Åsa ');
    await submit();

    const sent = request('POST', JOIN);
    expect(sent.request.body.nickname).toBe('Åsa');
    expect(sent.request.body.joinId).toMatch(/^[0-9a-f-]{36}$/);
    sent.flush({ token: 'secret' });
    await render();

    expect(url()).toBe(`/play/${PIN}`);
    expect(localStorage.getItem(TOKEN_KEY)).toBe('secret');
    expect(socket().url).toBe(`ws://${location.host}/api/live`);
    await accept();
    expect(socket().header('passcode')).toBe('secret');
    expect(socket().sent.join()).toContain('destination:/user/queue/game');
    await send({ me, playerCount: 3 });

    expect(heading()).toBe(welcome());
    expect(page.textContent).toContain('Åsa');
    expect(page.textContent).toContain('482 913');
    expect(page.textContent).toContain('3 players in the game');
  });

  it('asks for what is missing without sending anything', async () => {
    await open('/play');
    await submit();

    expect(describedBy('pin')).toContain(en.join.pinMissing);
    expect(describedBy('nickname')).toContain(en.join.nicknameMissing);
    expect(document.activeElement?.id).toBe('pin');
  });

  it('retries a lost response as the same player, and another name as someone new', async () => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    const first = await attempt();
    await lose(first);
    expect(page.textContent).toContain(en.errors.noAnswer);
    expect(page.textContent).toContain(en.join.again);

    const second = await attempt();
    expect(joinId(second)).toBe(joinId(first));
    await lose(second);

    await fillIn(null, 'Åsa L');
    const third = await attempt();
    expect(joinId(third)).not.toBe(joinId(first));
    await lose(third);
  });

  it.each([
    ['nickname_taken', 409, 'nickname'],
    ['game_not_found', 404, 'pin'],
  ] as const)('tells of %s at its field until that changes', async (code, status, field) => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    await submit();
    await answer('POST', JOIN, { code }, status);

    expect(describedBy(field)).toContain(en.errors[code]);
    expect(page.querySelector(`#${field}`)!.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement?.id).toBe(field);

    await type(`#${field}`, field === 'pin' ? '111111' : 'Bo');
    expect(describedBy(field)).not.toContain(en.errors[code]);
  });

  it.each([
    ['game_full', 409],
    ['game_locked', 409],
    ['game_finished', 409],
    ['too_many_attempts', 429],
    ['player_removed', 403],
    ['internal_error', 500],
  ] as const)('tells of %s above the button', async (code, status) => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    await submit();
    await answer('POST', JOIN, { code }, status);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(en.errors[code]);
  });

  it.each(['en', 'sv'])(
    'takes the server’s error away at the next press, also when a field is wrong (%s)',
    async (language) => {
      await open(`/play/${PIN}`);
      if (language === 'sv') {
        TestBed.inject(TranslateService).setTranslation('sv', sv);
        TestBed.inject(TranslateService).use('sv');
        await render();
      }
      const text = language === 'sv' ? sv : en;
      await fillIn(null, 'Åsa');
      await submit();
      await answer('POST', JOIN, { code: 'game_full' }, 409);
      expect(page.textContent).toContain(text.errors.game_full);

      await fillIn(null, '');
      await submit();

      expect(page.textContent).not.toContain(text.errors.game_full);
      expect(describedBy('nickname')).toContain(text.join.nicknameMissing);
    },
  );

  it('asks again about a name that was taken, which may be free by now', async () => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    await submit();
    await answer('POST', JOIN, { code: 'nickname_taken' }, 409);

    await submit();
    expect(describedBy('nickname')).not.toContain(en.errors.nickname_taken);
    await answer('POST', JOIN, { token: 'secret' }, 201);
    await accept();
    await send({ me, playerCount: 1 });
    expect(heading()).toBe(welcome());
  });

  it('keeps a wrong PIN refused without asking again', async () => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    await submit();
    await answer('POST', JOIN, { code: 'game_not_found' }, 404);

    // close() checks that nothing was sent.
    await submit();

    expect(describedBy('pin')).toContain(en.errors.game_not_found);
  });

  it('shows what the server refuses in a nickname at the nickname', async () => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    await submit();
    const errors = [{ pointer: '/nickname', code: 'invalid' }];
    await answer('POST', JOIN, { code: 'validation_failed', errors }, 400);

    expect(describedBy('nickname')).toContain(en.join.nicknameInvalid);
  });

  it.each(['\u200b\u200b', '\u3164', ' \u2800 '])(
    'asks for a visible nickname and sends nothing (%j)',
    async (nickname) => {
      await open(`/play/${PIN}`);
      await fillIn(null, nickname);
      await submit();

      // close() checks that nothing was sent.
      expect(describedBy('nickname')).toContain(en.join.nicknameInvisible);
    },
  );

  it('joins as someone new after the host removed the player of a lost response', async () => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    const first = await attempt();
    await lose(first);
    const second = await attempt();
    second.flush({ code: 'player_removed' }, { status: 403, statusText: '403' });
    await render();

    const third = await attempt();

    expect(joinId(third)).not.toBe(joinId(first));
    await lose(third);
  });

  it('does not take a join id to another game', async () => {
    await open('/play');
    await fillIn(PIN, 'Åsa');
    const first = await attempt();
    await lose(first);

    await fillIn('111111', 'Åsa');
    await submit();
    const second = request('POST', '/api/games/111111/players');

    expect(joinId(second)).not.toBe(joinId(first));
    await lose(second);
  });

  it.each(['/play', `/play/${PIN}`])(
    'does not join a second time from %s when this browser is already in the game',
    async (address) => {
      await open(address);
      await fillIn(PIN, 'Åsa');
      // Joined in another tab, and no storage event has come.
      localStorage.setItem(TOKEN_KEY, 'secret');

      await submit();

      // close() checks that nothing was sent.
      expect(url()).toBe(`/play/${PIN}`);
      await accept();
      await send({ me });
      expect(socket().header('passcode')).toBe('secret');
      expect(heading()).toBe(welcome());
    },
  );
});

describe('A player in a game', () => {
  it('is the same player after a reload, without the form', async () => {
    localStorage.setItem(TOKEN_KEY, 'secret');

    await open(`/play/${PIN}`);
    expect(heading()).toBe(en.player.connecting.title);
    await accept();
    await send({ me });

    expect(page.querySelector('form')).toBeNull();
    expect(heading()).toBe(welcome());
  });

  it('follows when another tab joins the same game', async () => {
    await open(`/play/${PIN}`);

    localStorage.setItem(TOKEN_KEY, 'secret');
    window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY }));
    await render();
    await accept();
    await send({ me });

    expect(heading()).toBe(welcome());
  });

  it.each(['<b>x</b>', '{{name}}', 'Bo  {{pin}}'])(
    'welcomes the player by the nickname as it is written (%s)',
    async (nickname) => {
      await joinedAndWaiting();
      for (const state of ['LOBBY', 'QUESTION_OPEN'] as const) {
        const own = { ...me, nickname };
        await send({ revision: state === 'LOBBY' ? 2 : 3, state, playing: false, me: own });

        const shown = page.querySelector('h1')!;
        expect(shown.textContent).toBe(en.player.lobby.title.replace('{{name}}', () => nickname));
        expect(shown.children).toHaveLength(0);
        expect(shown.classList).toContain('verbatim');
      }
    },
  );

  it('shows each newer state and ignores an older one', async () => {
    await joinedAndWaiting();

    await send({ revision: 5, playerCount: 4, me });
    await send({ revision: 4, playerCount: 9, me });
    expect(page.textContent).toContain('4 players in the game');

    await send({ revision: 6, state: 'QUESTION_OPEN', playing: false, me });
    expect(heading()).toBe(filled(en.player.late.title, { name: me.nickname }));
    await send({ revision: 7, state: 'FINISHED', me });
    expect(heading()).toBe(en.final.over);
  });

  it('says that the connection is lost, and takes up where it was', async () => {
    await joinedAndWaiting();

    socket().close();
    await render();
    expect(page.textContent).toContain(en.game.lost);
    expect(heading()).toBe(welcome());

    await vi.waitFor(() => expect(FakeSocket.all.length).toBe(2), { timeout: 3000 });
    await accept();
    await send({ me, playerCount: 5 });

    expect(socket().header('passcode')).toBe('secret');
    expect(page.textContent).not.toContain(en.game.lost);
    expect(page.textContent).toContain('5 players in the game');
  });

  it('notices at once that the device went offline', async () => {
    await joinedAndWaiting();

    window.dispatchEvent(new Event('offline'));
    await render();

    expect(page.textContent).toContain(en.game.lost);
  });

  it('is told when removed, and joins again as someone new', async () => {
    await open(`/play/${PIN}`);
    await fillIn(null, 'Åsa');
    const first = await attempt();
    first.flush({ token: 'secret' });
    await render();
    await accept();
    await send({ me });

    socket().receive('ERROR\nmessage:player_removed\n\n');
    await render();

    expect(heading()).toBe(en.player.removed.title);
    expect(document.activeElement).toBe(page.querySelector('h1'));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();

    await press(en.player.removed.again);
    expect(page.querySelector<HTMLInputElement>('#pin')!.value).toBe('482 913');
    await fillIn(null, 'Åsa');
    const again = await attempt();
    expect(joinId(again)).not.toBe(joinId(first));
    await lose(again);
  });

  it('follows when another tab joins again after this player was removed', async () => {
    await joinedAndWaiting();
    socket().receive('ERROR\nmessage:player_removed\n\n');
    await render();

    localStorage.setItem(TOKEN_KEY, 'second');
    window.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY }));
    await render();
    await accept();
    await send({ me });

    expect(socket().header('passcode')).toBe('second');
    expect(heading()).toBe(welcome());
  });

  it('takes up the game rather than the form if another tab has joined again', async () => {
    await joinedAndWaiting();
    socket().receive('ERROR\nmessage:player_removed\n\n');
    await render();
    // As on a phone whose other tab slept through the event.
    localStorage.setItem(TOKEN_KEY, 'second');

    await press(en.player.removed.again);
    await accept();

    expect(page.querySelector('form')).toBeNull();
    expect(socket().header('passcode')).toBe('second');
  });

  it('stays in the game after a refusal that does not end it', async () => {
    localStorage.setItem(TOKEN_KEY, 'secret');
    await open(`/play/${PIN}`);

    await refuse('internal_error');

    expect(page.textContent).toContain(en.game.lost);
    expect(localStorage.getItem(TOKEN_KEY)).toBe('secret');
    await vi.waitFor(() => expect(FakeSocket.all.length).toBe(2), { timeout: 3000 });
    await accept();
    await send({ me });
    expect(heading()).toBe(welcome());
  });

  it('gets the form, and is told, when the token is of a game that is over', async () => {
    localStorage.setItem(TOKEN_KEY, 'old');

    await open(`/play/${PIN}`);
    await refuse('game_not_found');

    expect(page.querySelector('form')).not.toBeNull();
    expect(page.textContent).toContain(en.join.earlierOver);
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('is told when the game goes away while waiting', async () => {
    await joinedAndWaiting();

    socket().receive('ERROR\nmessage:game_not_found\n\n');
    await render();

    expect(heading()).toBe(en.player.gone.title);
  });

  it('closes the connection when the page is left', async () => {
    await joinedAndWaiting();
    const first = socket();

    await TestBed.inject(Router).navigateByUrl('/no/such/page');
    await render();

    expect(first.sent.some((frame) => frame.startsWith('DISCONNECT'))).toBe(true);
  });
});

describe('A live connection that never gets through', () => {
  it('tells a player to ask the host, without a way to the guide', async () => {
    localStorage.setItem(TOKEN_KEY, 'player-token');
    await open(`/play/${PIN}`);
    await neverThrough();
    await answer('GET', '/api/info', { version: '1.0.0' });

    expect(page.textContent).toContain(en.game.blocked);
    expect(page.textContent).toContain(en.game.blockedPlayer);
    expect(page.querySelector('app-connection-status a')).toBeNull();
  });
});
