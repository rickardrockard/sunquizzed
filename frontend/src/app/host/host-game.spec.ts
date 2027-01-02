import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import en from '../../../public/i18n/en.json';
import hostTexts from './texts.en.json';
import sv from '../../../public/i18n/sv.json';
import { GameState } from '../game/game-state';
import { SETTLE } from '../game/settle';
import {
  answer,
  button,
  close,
  filled,
  http,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  until,
} from '../testing/harness';
import { FakeSocket, accept, send, socket, useFakeSockets } from '../testing/live-server';
import { beingRead, question, untimed } from '../testing/questions';
import { HOLD } from './host-game';

const PIN = '482913';
const TOKEN_KEY = `sunquizzed.token.host.${PIN}`;
const ADVANCE = `/api/games/${PIN}/advance`;

const heading = () => page.querySelector('h1')?.textContent?.trim();
const text = () => page.textContent!.replace(/\s+/g, ' ');
/** Makes every box lower than what is in it, which jsdom cannot find out by itself. */
function overflowing(): void {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(900);
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
}
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, SETTLE + 50));
  await render();
};

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    role: 'host',
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: question(),
    players: [],
    playerCount: 8,
    answers: { received: 3, expected: 8 },
    ...next,
  });
}

async function hosting(next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(TOKEN_KEY, 'host-token');
  await open(`/host/${PIN}`);
  await accept();
  await state(next);
}

const closed: Partial<GameState> = {
  state: 'QUESTION_CLOSED',
  solution: { k1: ['a'] },
  answers: { received: 8, expected: 8, counts: { k1: { a: 6, b: 2, c: 0 } } },
};

const standings = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((nickname, index) => ({
  rank: index + 1,
  nickname,
  points: 900 - index * 100,
  gained: 100,
}));

/** The words of the question, as its design shows them. */
const asked = () => page.querySelector('.d-words')?.textContent?.trim();

beforeEach(() => {
  localStorage.clear();
  useFakeSockets();
  revision = 0;
});

afterEach(() => {
  close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('The host during a game', () => {
  it('shows the question, the time and how many have answered', async () => {
    await hosting();

    expect(asked()).toBe('Capitals?');
    expect(text()).toContain(filled(hostTexts.host.answeredOf, { received: 3, expected: 8 }));
    expect(page.querySelector('[role=timer]')).not.toBeNull();
    expect(text()).toContain('482 913');
    expect(button(hostTexts.host.closeNow)).toBeTruthy();
  });

  it('writes what the answers give in the large text of the screen', async () => {
    const asked = question();
    const design = { ...asked.design, pointsByCount: [1] };
    await hosting({ question: { ...asked, design } });

    await until(() => expect(page.querySelector('app-worth p')).not.toBeNull());
    // The theme is not loaded here.
    document.documentElement.style.setProperty('--text-stage-body', '32px');
    const worth = page.querySelector('app-worth')!;
    expect(getComputedStyle(worth).fontSize).toBe('32px');
    document.documentElement.style.removeProperty('--text-stage-body');
  });

  it('shows the right answer and how many picked each once it is closed', async () => {
    await hosting(closed);

    await until(() => expect(page.querySelectorAll('app-design-view .dc')).toHaveLength(3));
    const options = [...page.querySelectorAll('app-design-view .dc')].map((card) =>
      card.textContent!.replace(/\s+/g, ''),
    );
    const words = (text: string) => text.replace(/\s+/g, '');
    expect(options).toEqual([
      words(`A Oslo ${en.result.correctOne} 6 ${en.host.answersWord}`),
      words(`B Bergen 2 ${en.host.answersWord}`),
      words(`C Umeå 0 ${en.host.answersWord}`),
    ]);
    // Unseen, with its room kept.
    expect(page.querySelector('[role=timer]')!.closest('.unseen')).not.toBeNull();
    expect(button(hostTexts.host.toLeaderboard)).toBeTruthy();
  });

  it('goes on from the screen it shows, and takes no second press for the next one', async () => {
    await hosting();

    await press(hostTexts.host.closeNow);
    const sent = request('POST', ADVANCE);
    expect(sent.request.body).toEqual({ state: 'QUESTION_OPEN', questionNumber: 1 });
    await press(hostTexts.host.closeNow);
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await state(closed);

    const next = button(hostTexts.host.toLeaderboard);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    // Nothing is sent: close() checks that.
    await press(hostTexts.host.toLeaderboard);
    await settle();
    expect(next.getAttribute('aria-disabled')).toBe('false');
    await press(hostTexts.host.toLeaderboard);
    await answer('POST', ADVANCE, { code: 'game_moved_on' }, 409);
    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('can go on at once when the state arrived though the response did not', async () => {
    await hosting();

    await press(hostTexts.host.closeNow);
    await state(closed);
    await loseConnection('POST', ADVANCE);
    await settle();

    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(button(hostTexts.host.toLeaderboard).getAttribute('aria-disabled')).toBe('false');
  });

  it('says that a step failed, and offers it again', async () => {
    await hosting();

    await press(hostTexts.host.closeNow);
    await loseConnection('POST', ADVANCE);

    expect(page.querySelector('[role=alert]')!.textContent).toContain(en.errors.noAnswer);
    expect(button(hostTexts.host.closeNow).getAttribute('aria-disabled')).toBe('false');
  });

  it('takes a held key as one press', async () => {
    await hosting();
    const key = (repeat: boolean) =>
      new KeyboardEvent('keydown', { key: 'Enter', repeat, cancelable: true, bubbles: true });
    const first = key(false);
    const held = key(true);

    button(hostTexts.host.closeNow).dispatchEvent(first);
    button(hostTexts.host.closeNow).dispatchEvent(held);

    expect(first.defaultPrevented).toBe(false);
    expect(held.defaultPrevented).toBe(true);
  });

  it('takes no press on the way out until the final screen has been there a moment', async () => {
    await hosting(closed);

    await state({ state: 'FINISHED', question: undefined, leaderboard: standings });

    const link = () => page.querySelector('footer a[href="/quizzes"]')!;
    expect(link().classList).toContain('settling');
    await settle();
    expect(link().classList).not.toContain('settling');
  });

  it('stops saying that the server did not answer once it is back', async () => {
    await hosting();
    await press(hostTexts.host.closeNow);
    await loseConnection('POST', ADVANCE);
    const before = socket();

    before.close();
    await render();
    expect(page.querySelector('[role=alert]')).not.toBeNull();
    await vi.waitFor(() => expect(socket()).not.toBe(before), { timeout: 3000 });
    await accept();
    await state({});

    expect(page.querySelector('[role=alert]')).toBeNull();
  });

  it('keeps a refusal that it knows of after the connection is back', async () => {
    await hosting();
    await press(hostTexts.host.closeNow);
    await answer('POST', ADVANCE, { code: 'not_allowed' }, 403);
    const before = socket();

    before.close();
    await vi.waitFor(() => expect(socket()).not.toBe(before), { timeout: 3000 });
    await accept();
    await state({});

    expect(page.querySelector('[role=alert]')!.textContent).toContain(en.errors.not_allowed);
  });

  it('leads from the last question to the final result', async () => {
    await hosting({ ...closed, questionNumber: 2 });

    expect(button(hostTexts.host.toFinal)).toBeTruthy();
  });

  it('shows everyone on the leaderboard, with the latest points', async () => {
    await hosting({ state: 'LEADERBOARD', leaderboard: standings });

    const rows = page.querySelectorAll('app-host-leaderboard li');
    expect(rows.length).toBe(standings.length);
    expect(rows[0].textContent!.replace(/\s+/g, ' ')).toContain(`${en.host.latest} +100`);
    // Everyone fits, as far as this screen can tell: nothing says that there are more.
    expect(text()).not.toContain(filled(en.game.scrollForAll, { count: standings.length }));
    expect(page.querySelector('app-standings [tabindex]')).toBeNull();
    expect(button(hostTexts.host.nextQuestion)).toBeTruthy();
  });

  it('says that there are more in a list that does not fit, which keys can reach', async () => {
    overflowing();
    await hosting({ state: 'LEADERBOARD', leaderboard: standings });
    await render();

    expect(text()).toContain(filled(en.game.scrollForAll, { count: standings.length }));
    const roll = page.querySelector('app-standings [role=region]')!;
    expect(roll.getAttribute('tabindex')).toBe('0');
    expect(roll.getAttribute('aria-label')).toBe(en.game.board);
  });

  it('marks all who share one of the first three places with its medal and the place', async () => {
    const shared = [
      { rank: 1, nickname: 'A', points: 900, gained: 0 },
      { rank: 1, nickname: 'B', points: 900, gained: 0 },
      { rank: 3, nickname: 'C', points: 500, gained: 0 },
      { rank: 4, nickname: 'D', points: 100, gained: 0 },
      { rank: 5, nickname: 'E', points: 0, gained: 0 },
    ];
    await hosting({ state: 'LEADERBOARD', leaderboard: shared });

    const medals = [...page.querySelectorAll('app-standings li')].map((row) => {
      const medal = row.querySelector('app-medal');
      return medal && medal.querySelector('.visually-hidden')!.textContent!.trim();
    });
    expect(medals).toEqual(['1st place', '1st place', '3rd place', null, null]);
    const ranks = [...page.querySelectorAll('app-standings li .rank')];
    expect(ranks.slice(3).map((rank) => rank.textContent!.trim())).toEqual(['4', '']);
  });

  it('shows everyone at the end in one list when the podium does not fit', async () => {
    const tied = Array.from({ length: 200 }, (_, i) => ({
      rank: 1,
      nickname: `P${i}`,
      points: 800,
      gained: 0,
    }));
    overflowing();
    await hosting({ state: 'FINISHED', question: undefined, leaderboard: tied });
    await render();

    // Too many winners to name.
    expect(heading()).toBe(hostTexts.host.result);
    expect(page.querySelectorAll('app-standings li app-medal').length).toBe(200);
    // What did not fit is out of sight and out of reach.
    expect(page.querySelector('main .podium')!.closest('[inert]')).not.toBeNull();
    expect(page.querySelector('a[href="/quizzes"]')).not.toBeNull();
  });

  it('names the winners, and keeps the result when the game is removed', async () => {
    const tied = [standings[0], { ...standings[0], nickname: 'B' }, { ...standings[2] }];
    await hosting({ state: 'FINISHED', question: undefined, leaderboard: tied });
    const title = filled(hostTexts.host.congratulations, { names: 'A and B' });
    expect(heading()).toBe(title);
    expect(page.querySelector('a[href="/quizzes"]')).not.toBeNull();

    socket().receive('ERROR\nmessage:game_not_found\n\n');
    await render();

    expect(heading()).toBe(title);
    expect(text()).not.toContain(en.game.lost);
  });

  it.each([
    [[{ rank: 1, nickname: 'A', points: 0, gained: 0 }], hostTexts.host.noPoints],
    [[], en.host.noPlayers],
  ])('congratulates no one without points (%j)', async (leaderboard, says) => {
    await hosting({ state: 'FINISHED', question: undefined, leaderboard });

    expect(heading()).toBe(en.final.over);
    expect(text()).toContain(says);
    // No one is first without a point.
    expect(text()).not.toContain('1st');
    expect(page.querySelectorAll('main li').length).toBe(leaderboard.length);
  });

  it.each(['en', 'sv'])('gives no place to a player without points (%s)', async (language) => {
    await hosting();
    if (language === 'sv') {
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('sv', sv);
      translate.use('sv');
    }
    await state({
      state: 'FINISHED',
      question: undefined,
      leaderboard: [
        { rank: 1, nickname: 'A', points: 800, gained: 0 },
        { rank: 2, nickname: 'B', points: 0, gained: 0 },
        { rank: 2, nickname: 'C', points: 0, gained: 0 },
      ],
    });

    const [podium, rest] = page.querySelectorAll('main ol');
    expect(podium.querySelectorAll('li').length).toBe(1);
    // Names and points, and no number before them.
    expect([...rest.querySelectorAll('li')].map((li) => li.querySelector('.number'))).toEqual([
      null,
      null,
    ]);
    expect(rest.textContent).toContain('B');
  });

  it('gives no place without points between two questions either', async () => {
    await hosting({
      state: 'LEADERBOARD',
      leaderboard: [
        { rank: 1, nickname: 'A', points: 800, gained: 800 },
        { rank: 2, nickname: 'B', points: 0, gained: 0 },
      ],
    });

    const [first, second] = page.querySelectorAll('main li .rank');
    expect(first.querySelector('.visually-hidden')!.textContent!.trim()).toBe('1st place');
    expect(second.textContent!.trim()).toBe('');
  });

  it('says one point in the singular on the final screen', async () => {
    await hosting({
      state: 'FINISHED',
      question: undefined,
      leaderboard: [
        { rank: 1, nickname: 'A', points: 1, gained: 1 },
        { rank: 2, nickname: 'B', points: 0, gained: 0 },
      ],
    });

    expect(text()).toContain(en.game.pointOne);
    expect(text()).not.toContain('1 points');
  });

  it('keeps the question about ending the game open while the question closes', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    await hosting();

    await press(hostTexts.host.end);
    await state(closed);

    expect(page.querySelector('dialog')).not.toBeNull();
  });
});

/** A device of a given kind, as far as media queries tell. */
function device({ touch = false, small = false }) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('pointer') ? touch : small,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

const lobby: Partial<GameState> = {
  state: 'LOBBY',
  questionNumber: 0,
  question: undefined,
  players: [
    { id: '1', nickname: 'Anna', connected: true },
    { id: '2', nickname: 'Bo', connected: true },
  ],
};

describe('The lobby', () => {
  it.each([
    [false, 500],
    [true, 0],
  ])('follows to who just joined, unless the screen takes touch (%s)', async (touch, top) => {
    device({ touch });
    await hosting(lobby);
    const roll = page.querySelector('.roll')!;
    Object.defineProperty(roll, 'scrollHeight', { value: 500 });
    Object.defineProperty(roll, 'scrollTop', { value: 0, writable: true });

    await state({
      ...lobby,
      players: [...lobby.players!, { id: '3', nickname: 'Cy', connected: true }],
    });

    expect(roll.scrollTop).toBe(top);
  });

  it('does not follow to who just joined while a mouse is over the list', async () => {
    device({ touch: false });
    await hosting(lobby);
    const roll = page.querySelector('.roll')!;
    Object.defineProperty(roll, 'scrollHeight', { value: 500 });
    Object.defineProperty(roll, 'scrollTop', { value: 0, writable: true });

    roll.dispatchEvent(new Event('pointermove'));
    await state({
      ...lobby,
      players: [...lobby.players!, { id: '3', nickname: 'Cy', connected: true }],
    });

    expect(roll.scrollTop).toBe(0);
  });

  it.each([
    [false, false],
    [true, true],
  ])('keeps a removed row on a touch screen (%s)', async (touch, stays) => {
    device({ touch });
    await hosting(lobby);
    await press(filled(hostTexts.host.remove, { name: 'Anna' }));
    vi.useFakeTimers();
    try {
      request('DELETE', `/api/games/${PIN}/players/1`).flush(null, {
        status: 204,
        statusText: 'No Content',
      });
      await vi.advanceTimersByTimeAsync(HOLD + 1);
    } finally {
      vi.useRealTimers();
    }
    await state({ ...lobby, players: lobby.players!.slice(1) });

    expect(text().includes('Anna')).toBe(stays);
  });

  it.each([
    [false, '.players-side'],
    [true, 'footer'],
  ])('says what is wrong by the button in a small window (%s)', async (small, where) => {
    device({ small });
    await hosting(lobby);

    socket().close();
    await render();

    expect(page.querySelector(where)!.textContent).toContain(en.game.lost);
  });
});

describe('A host who left', () => {
  const listed = () => answer('GET', '/api/quizzes', { quizzes: [] });

  it('finds the running game from the quiz list', async () => {
    localStorage.setItem(TOKEN_KEY, 'host-token');
    await open('/quizzes');
    await listed();

    await accept();
    await send({ role: 'host', state: 'QUESTION_OPEN', questionNumber: 1 });

    const link = page.querySelector(`a[href="/host/${PIN}"]`)!;
    expect(link.textContent!.trim()).toBe(
      filled(en.running.back, { title: 'Huvudstäder', pin: '482 913' }),
    );
    // And lets go of it: a game is kept for as long as its host is connected.
    expect(socket().sent.some((frame) => frame.startsWith('DISCONNECT'))).toBe(true);
  });

  it('is not offered a finished game, and a game that is gone is forgotten', async () => {
    localStorage.setItem(TOKEN_KEY, 'host-token');
    localStorage.setItem('sunquizzed.token.host.111111', 'old');
    await open('/quizzes');
    await listed();

    // The games are asked for in the order of their PINs.
    const [gone] = FakeSocket.all;
    gone.readyState = 1;
    gone.onopen!();
    gone.receive('ERROR\nmessage:game_not_found\n\n');
    await accept();
    await send({ role: 'host', state: 'FINISHED' });

    expect(page.querySelector('a[href^="/host/"]')).toBeNull();
    expect(localStorage.getItem('sunquizzed.token.host.111111')).toBeNull();
    expect(localStorage.getItem(TOKEN_KEY)).toBe('host-token');
  });
});

describe('The host while the question is read', () => {
  const reading: Partial<GameState> = {
    state: 'QUESTION_READING',
    question: beingRead(),
    answers: { received: 0, expected: 8 },
  };

  it('shows the question alone, with nothing to press for going on', async () => {
    await hosting(reading);

    expect(asked()).toBe('Capitals?');
    expect(text()).toContain(en.game.answersComing);
    // All of the 3 seconds are left, or nearly: the bar that fills has barely begun.
    const fill = page.querySelector<HTMLElement>('app-answers-coming app-timeline.filling span')!;
    expect(parseFloat(fill.style.getPropertyValue('--share'))).toBeLessThan(10);
    expect(page.textContent).not.toContain('Oslo');
    // How many have answered has its room, unseen: there is nothing to answer yet.
    expect(page.querySelector('.side p[role=status]')!.classList).toContain('unseen');
    expect(() => button(hostTexts.host.closeNow)).toThrow();
    expect(page.querySelector('footer a')).toBeNull();
    expect(page.querySelector('[role=timer]')!.closest('.unseen')).not.toBeNull();
    expect(button(hostTexts.host.end)).toBeTruthy();
    expect(page.querySelector('main app-language-choice')!.classList).toContain('unseen');
  });

  it('takes no press that lands just as the options appear', async () => {
    await hosting(reading);
    await state({});

    // Nothing is sent: close() checks that.
    expect(button(hostTexts.host.closeNow).getAttribute('aria-disabled')).toBe('true');
    await press(hostTexts.host.closeNow);

    await settle();
    await press(hostTexts.host.closeNow);
    const sent = request('POST', ADVANCE);
    expect(sent.request.body).toEqual({ state: 'QUESTION_OPEN', questionNumber: 1 });
    sent.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('stays where it has been scrolled to when the options appear', async () => {
    await hosting(reading);
    const scrolled = vi.fn();
    page.querySelector('main')!.scrollTo = scrolled;

    await state({});

    expect(scrolled).not.toHaveBeenCalled();
    // A new screen is read from its top.
    await state({ state: 'QUESTION_CLOSED', solution: closed.solution });
    expect(scrolled).toHaveBeenCalled();
    await settle();
  });

  it('does the same after the next question button, and keeps the heading', async () => {
    await hosting({ state: 'LEADERBOARD', leaderboard: standings });
    await state({ ...reading, questionNumber: 2 });
    const shown = page.querySelector('h1');
    await settle();

    await state({ questionNumber: 2 });

    expect(page.querySelector('h1')).toBe(shown);
    expect(button(hostTexts.host.closeNow).getAttribute('aria-disabled')).toBe('true');
    await settle();
  });
});

describe('The host by the timing of a question', () => {
  const waiting = () =>
    [...page.querySelectorAll('p')].find((p) => p.textContent!.includes(hostTexts.host.waiting));

  it('has no clock without a time limit, and says that the game waits', async () => {
    await hosting({ question: untimed() });

    expect(page.querySelector('[role=timer]')).toBeNull();
    expect(waiting()!.closest('.unseen')).toBeNull();
    expect(text()).toContain(filled(hostTexts.host.answeredOf, { received: 3, expected: 8 }));
    expect(button(hostTexts.host.closeNow)).toBeTruthy();

    await state({ ...closed, question: untimed() });
    expect(waiting()!.closest('.unseen')).not.toBeNull();
  });

  it('shows the players that speed gives no extra points', async () => {
    await hosting({ question: { ...question(), timing: 'limit' } });

    expect(text()).toContain(en.game.noSpeedBonus);
    expect(page.querySelector('[role=timer]')).not.toBeNull();
  });
});

describe('An info page on the host’s screen', () => {
  const sheet = (words: string) => ({
    rows: [[{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: words }] }]],
    asks: [],
  });
  const info = (next: Partial<GameState> = {}, number = 1, count = 1): Partial<GameState> => ({
    state: 'PAGE',
    questionNumber: 0,
    questionCount: 2,
    question: undefined,
    answers: undefined,
    page: { number, count, design: sheet(`Part ${number}`) },
    ...next,
  });
  const go = () => page.querySelector<HTMLButtonElement>('footer .go')!;
  const label = () => go().textContent!.trim();

  it('shows the page and no question, with how to join and the ways on and out', async () => {
    await hosting(info());

    await until(() => expect(asked()).toBe('Part 1'));
    expect(heading()).toBe(en.game.infoPage);
    expect(text()).not.toContain(filled(en.game.questionOf, { number: 0, count: 2 }));
    expect(text()).toContain('482 913');
    expect(label()).toBe(hostTexts.host.next);
    expect(button(hostTexts.host.players)).toBeTruthy();
    expect(button(hostTexts.host.end)).toBeTruthy();
    expect(page.querySelector('[role=timer]')).toBeNull();

    await press(hostTexts.host.players);
    expect(page.querySelector('dialog .now')!.textContent).toContain(en.game.infoPage);
    // What a screen reader is told of the game behind the list.
    expect(page.querySelector('dialog p[role=status]')!.textContent!.trim()).toBe(en.game.infoPage);
  });

  it('says of a lost connection nothing about an open question', async () => {
    await hosting(info());
    await until(() => expect(asked()).toBe('Part 1'));

    socket().close();
    await render();

    expect(text()).toContain(en.game.lost);
    expect(text()).toContain(hostTexts.host.lostPage);
    expect(text()).not.toContain(hostTexts.host.lostDetail);
  });

  it('names the page in a press, and gives a second press no page to skip', async () => {
    await hosting(info({}, 1, 2));
    await until(() => expect(asked()).toBe('Part 1'));

    go().click();
    go().click();
    await render();
    const sent = request('POST', ADVANCE);
    expect(sent.request.body).toEqual({ state: 'PAGE', questionNumber: 0, page: 1 });
    sent.flush(null, { status: 204, statusText: '' });

    await state(info({}, 2, 2));
    // A press that lands just as the next page comes is not taken.
    go().click();
    await render();
    http.expectNone(ADVANCE);
    await until(() => expect(asked()).toBe('Part 2'));
    await settle();
    go().click();
    await render();
    expect(request('POST', ADVANCE).request.body).toEqual({
      state: 'PAGE',
      questionNumber: 0,
      page: 2,
    });
  });

  it('takes the focus to each new page, also from the button that brought it', async () => {
    await hosting(info({}, 1, 2));
    await until(() => expect(asked()).toBe('Part 1'));

    go().focus();
    await state(info({}, 2, 2));
    await until(() => expect(document.activeElement).toBe(page.querySelector('h1')));
    // The status changes too, for a window whose focus does not move.
    expect(page.querySelector('main [role=status]')!.textContent!.trim()).toBe('Info page 2 of 2');
  });

  it('says what comes after it: a page, a question or the final result', async () => {
    const last = { questionNumber: 2, answers: undefined };
    await hosting({ ...closed, ...last, nextPage: true });
    expect(label()).toBe(hostTexts.host.next);

    await state({ ...closed, ...last });
    expect(label()).toBe(hostTexts.host.toFinal);

    await state(info({ ...last, nextPage: true }, 1, 2));
    expect(label()).toBe(hostTexts.host.next);
    await state(info(last, 2, 2));
    expect(label()).toBe(hostTexts.host.toFinal);

    await state({ state: 'LEADERBOARD', leaderboard: standings, nextPage: true });
    expect(label()).toBe(hostTexts.host.next);
    await state({ state: 'LEADERBOARD', leaderboard: standings });
    expect(label()).toBe(hostTexts.host.nextQuestion);
    // A leaderboard comes first, and then the page.
    await state({ ...closed, nextPage: false });
    expect(label()).toBe(hostTexts.host.toLeaderboard);
  });

  it('has nothing to judge on a phone', async () => {
    localStorage.setItem(TOKEN_KEY, 'host-token');
    await open(`/host/${PIN}/answers`);
    await accept();
    await state(info());

    expect(heading()).toBe(hostTexts.judging.nothing.title);
  });
});
