import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import en from '../../../public/i18n/en.json';
import sv from '../../../public/i18n/sv.json';
import { ANSWER_TIMEOUT } from '../game/game-api';
import { GameState } from '../game/game-state';
import { GLANCE, SETTLE } from '../game/settle';
import { RETRY } from './answer-sender';
import {
  answer,
  button,
  close,
  filled,
  open,
  page,
  press,
  render,
  until,
} from '../testing/harness';
import { http, loseConnection, request } from '../testing/harness';
import { accept, send, socket, useFakeSockets } from '../testing/live-server';
import { beingRead, question, trueOrFalse, untimed } from '../testing/questions';

const PIN = '482913';
const TOKEN_KEY = `sunquizzed.token.player.${PIN}`;
const ANSWERS = `/api/games/${PIN}/answers`;
const me = { nickname: 'Åsa', points: 0, rank: 1 };

const heading = () => page.querySelector('h1')?.textContent?.trim();
const options = () => [...page.querySelectorAll<HTMLButtonElement>('.d-press')];
const option = (text: string) => options().find((o) => o.textContent!.includes(text))!;
/** The card of an option, which has what is said of it beside its button. */
const card = (text: string) => option(text).closest('.dc')!;
async function pick(text: string): Promise<void> {
  option(text).click();
  await render();
}

/** Time skipped, so that options that have just appeared have been there long enough to press. */
let skipped = 0;
const glance = () => (skipped += GLANCE);

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: question(),
    playing: true,
    playerCount: 3,
    me,
    ...next,
  });
  glance();
}

async function playing(next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(TOKEN_KEY, 'secret');
  await open(`/play/${PIN}`);
  await accept();
  await state(next);
}

const sendButton = () => page.querySelector<HTMLButtonElement>('.bar button')!;
/** Chooses an option and presses the button that sends. */
async function submit(text: string): Promise<void> {
  await pick(text);
  page.querySelector<HTMLButtonElement>('.bar button')?.click();
  await render();
}
const pause = async () => {
  await new Promise((resolve) => setTimeout(resolve, SETTLE + 50));
  await render();
};
/** A state that has arrived and is not shown yet. */
const arrive = (next: Partial<GameState>) =>
  socket().receive(
    'MESSAGE\nsubscription:sub-0\nmessage-id:9\ndestination:/user/queue/game\n\n' +
      JSON.stringify({
        revision: ++revision,
        role: 'player',
        state: 'QUESTION_OPEN',
        question: question(),
        playing: true,
        questionCount: 2,
        playerCount: 3,
        me,
        ...next,
      }),
  );
const retried = () => vi.waitFor(() => http.expectOne(ANSWERS), { timeout: 3000 });

/** The words of the question, as its design shows them. */
const asked = () => page.querySelector('.d-words')?.textContent?.trim();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useFakeSockets();
  revision = 0;
  skipped = 0;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + skipped);
});

afterEach(() => {
  close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Answering a question', () => {
  it('shows the question, the options and the time left', async () => {
    await playing({ question: question(false, 14_000) });

    // A phone fetches the part that shows a design.
    await until(() => expect(asked()).toBe('Capitals?'));
    expect(options().map((o) => o.textContent!.replace(/\s+/g, ''))).toEqual([
      'AOslo',
      'BBergen',
      'CUmeå',
    ]);
    const timer = page.querySelector('[role=timer]')!;
    expect(timer.getAttribute('aria-label')).toBe(filled(en.game.secondsLeft, { count: 14 }));
    expect(page.textContent).toContain(filled(en.game.questionOf, { number: 1, count: 2 }));
  });

  it('counts down from what the server said, whatever the clock of the device says', async () => {
    let now = Date.parse('1999-01-01');
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    await playing({ question: question(false, 14_000) });

    now += 5_000;

    await vi.waitFor(() =>
      expect(page.querySelector('[role=timer]')!.getAttribute('aria-label')).toBe(
        filled(en.game.secondsLeft, { count: 9 }),
      ),
    );
  });

  it('sends with the button, and says that the answer has arrived', async () => {
    await playing({ question: trueOrFalse });

    await pick(en.questionType['aa69e2f4-b35f-41c8-ab8b-4b4d17367812'].options.true);
    // Nothing is sent by the press on the answer.
    http.expectNone(ANSWERS);
    sendButton().click();
    await render();
    const sent = request('POST', ANSWERS);
    expect(sent.request.body).toEqual({ questionNumber: 1, answer: { k1: ['a'] } });
    expect(sent.request.headers.get('Game-Token')).toBe('secret');
    // A second press sends nothing: close() checks that.
    await submit('False');
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();

    expect(page.textContent).toContain(en.answer.arrived);
    expect(card('True').textContent).toContain(en.answer.yours);
    expect(option('True').getAttribute('aria-pressed')).toBe('true');
    expect(option('False').getAttribute('aria-disabled')).toBe('true');
  });

  it('lets several be picked and sends them with a button', async () => {
    await playing({ question: question(true) });
    const send = () => page.querySelector<HTMLButtonElement>('.bar button')!;
    expect(send().getAttribute('aria-disabled')).toBe('true');
    send().click();

    await pick('Oslo');
    await pick('Umeå');
    expect(send().textContent!.trim()).toBe(en.answer.send);
    send().click();
    await render();

    const sent = request('POST', ANSWERS);
    expect(sent.request.body.answer).toEqual({ k1: ['a', 'c'] });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    expect(page.textContent).toContain(en.answer.arrived);
    expect(page.querySelector('.bar button')).toBeNull();
  });

  it('sends an answer again when the response is lost, until it gets through', async () => {
    await playing();

    await submit('Oslo');
    await loseConnection('POST', ANSWERS);
    expect(page.textContent).toContain(en.answer.retrying);
    expect(option('Bergen').getAttribute('aria-disabled')).toBe('true');

    const again = await retried();
    expect(again.request.body).toEqual({ questionNumber: 1, answer: { k1: ['a'] } });
    again.flush(null, { status: 204, statusText: 'No Content' });
    await render();

    expect(page.textContent).toContain(en.answer.arrived);
    expect(page.textContent).not.toContain(en.answer.retrying);
  });

  it('sends an answer that was on its way again after a reload', async () => {
    sessionStorage.setItem(
      `sunquizzed.answer.${PIN}`,
      JSON.stringify({ token: 'secret', question: 1, answer: { k1: ['b'] } }),
    );

    await playing();

    const sent = request('POST', ANSWERS);
    expect(sent.request.body.answer).toEqual({ k1: ['b'] });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('shows an answer that the server has, without sending it', async () => {
    await playing({ answer: { k1: ['b'] } });

    expect(page.textContent).toContain(en.answer.arrived);
    expect(card('Bergen').textContent).toContain(en.answer.yours);
  });

  it('says so when the question closed before the answer arrived', async () => {
    await playing();

    await submit('Oslo');
    await answer('POST', ANSWERS, { code: 'question_closed' }, 409);
    expect(page.querySelector('[role=alert]')!.textContent).toContain(en.errors.question_closed);
    await state({
      state: 'QUESTION_CLOSED',
      result: { share: 0, points: 0 },
      solution: { k1: ['a'] },
    });

    expect(heading()).toBe(en.result.none);
    expect(page.textContent).toContain(en.result.tooLate);
  });

  it('stays usable while the live connection is away', async () => {
    await playing();

    socket().close();
    await render();
    expect(page.textContent).toContain(en.game.lost);
    await submit('Oslo');

    await answer('POST', ANSWERS, null, 204);
    expect(page.textContent).toContain(en.answer.arrived);
  });

  it('forgets the game when the server says it is gone', async () => {
    await playing();

    await submit('Oslo');
    await answer('POST', ANSWERS, { code: 'game_not_found' }, 404);

    expect(heading()).toBe(en.player.gone.title);
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});

describe('A press that was meant for something else', () => {
  it('is not taken when the next question has replaced the one that was pressed', async () => {
    await playing();

    await state({ questionNumber: 2 });
    await submit('Oslo');

    // Nothing is sent: close() checks that.
    expect(option('Oslo').getAttribute('aria-disabled')).toBe('true');
    await pause();
    expect(option('Oslo').getAttribute('aria-disabled')).toBe('false');
    await submit('Oslo');
    const sent = request('POST', ANSWERS);
    expect(sent.request.body.questionNumber).toBe(2);
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('keeps the button from sending for a moment', async () => {
    await playing({ question: question(true) });

    await state({ questionNumber: 2, question: question(true) });
    await pick('Oslo');
    sendButton().click();

    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
  });

  it.each([[false], [true]])(
    'never answers a question that is not yet on the screen (several: %s)',
    async (multiple) => {
      await playing({ question: question(multiple) });
      await pick('Oslo');

      arrive({ questionNumber: 2, question: question(multiple) });
      sendButton().click();
      await render();

      // Nothing is sent: close() checks that.
      expect(page.textContent).not.toContain(en.answer.sending);
    },
  );

  it('is taken at once after a result, where nothing was in the way', async () => {
    await playing();

    await state({ state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });
    await pause();
    await state({ questionNumber: 2 });
    await submit('Oslo');

    await answer('POST', ANSWERS, null, 204);
  });

  it('is not taken when the result only flashed by, as after a stall', async () => {
    await playing();

    await state({ state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });
    await state({ state: 'LEADERBOARD', result: { share: 0, points: 0 } });
    await state({ questionNumber: 2 });
    await submit('Oslo');

    // Nothing is sent: close() checks that.
    expect(option('Oslo').getAttribute('aria-disabled')).toBe('true');
    await pause();
    expect(option('Oslo').getAttribute('aria-disabled')).toBe('false');
  });

  it('is taken at once by a late joiner on the first question they play', async () => {
    await playing({ playing: false });

    await state({ questionNumber: 2 });

    expect(option('Oslo').getAttribute('aria-disabled')).toBe('false');
    await submit('Oslo');
    await answer('POST', ANSWERS, null, 204);
  });
});

describe('An answer that may not get through', () => {
  it('is kept through a reload, and sent again', async () => {
    await playing();
    await submit('Bergen');
    await loseConnection('POST', ANSWERS);
    close();

    useFakeSockets();
    await playing();

    const again = request('POST', ANSWERS);
    expect(again.request.body).toEqual({ questionNumber: 1, answer: { k1: ['b'] } });
    again.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('is told to have come too late, also after a reload', async () => {
    sessionStorage.setItem(
      `sunquizzed.answer.${PIN}`,
      JSON.stringify({ token: 'secret', question: 1, answer: { k1: ['b'] } }),
    );

    await playing({ state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });

    expect(heading()).toBe(en.result.none);
    expect(page.textContent).toContain(en.result.tooLate);
  });

  it('is sent again at once when the network is back', async () => {
    await playing();
    await submit('Oslo');
    await loseConnection('POST', ANSWERS);

    window.dispatchEvent(new Event('online'));

    request('POST', ANSWERS).flush(null, { status: 204, statusText: 'No Content' });
    await render();
    expect(page.textContent).toContain(en.answer.arrived);
  });

  it('waits only a few seconds for a response before it tries again', async () => {
    await playing();

    await submit('Oslo');

    // The time itself is kept by the browser's backend, which a test does not have.
    const sent = request('POST', ANSWERS);
    expect(sent.request.timeout).toBe(ANSWER_TIMEOUT);
    sent.error(new ProgressEvent('timeout'));
    await render();
    expect(page.textContent).toContain(en.answer.retrying);
  });

  it.each(['question_closed', 'already_answered'])(
    'leaves nothing to press once refused with %s',
    async (code) => {
      await playing();
      await submit('Oslo');
      await answer('POST', ANSWERS, { code }, 409);

      await submit('Bergen');

      // Nothing is sent: close() checks that.
      expect(option('Bergen').getAttribute('aria-disabled')).toBe('true');
    },
  );

  it('does not carry what was picked over to the next question', async () => {
    await playing({ question: question(true) });
    await pick('Oslo');

    await state({ state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });
    await state({ questionNumber: 2, question: question(true) });

    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
  });
});

/** ADR 0021: a restarted server asks the open question again, and has no answers to it. */
describe('A restart of the backend', () => {
  const second = { questionNumber: 2, question: question() };
  const rest = { state: 'LEADERBOARD' as const, questionNumber: 1, question: undefined };

  /** The connection is lost and made again, with no state yet. */
  async function reconnect(): Promise<void> {
    const before = socket();
    before.close();
    await render();
    await vi.waitFor(() => expect(socket()).not.toBe(before), { timeout: 5000 });
    await accept();
  }

  const answered = async () => {
    await playing(second);
    await submit('Oslo');
    await answer('POST', ANSWERS, null, 204);
    expect(page.textContent).toContain(en.answer.arrived);
  };

  /** Nothing of the earlier answer is left, and another one can be sent. */
  async function canAnswerAgain(): Promise<void> {
    expect(page.textContent).not.toContain(en.answer.arrived);
    expect(page.textContent).not.toContain(en.answer.retrying);
    expect(option('Bergen').getAttribute('aria-disabled')).not.toBe('true');
    await submit('Bergen');
    const sent = request('POST', ANSWERS);
    expect(sent.request.body).toEqual({ questionNumber: 2, answer: { k1: ['b'] } });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  }

  it('lets a player answer again when the question number has fallen', async () => {
    await answered();

    await state(rest);
    await state(second);

    await canAnswerAgain();
  });

  it('lets a player answer again who missed the step back', async () => {
    await answered();

    await reconnect();
    await state(second);

    await canAnswerAgain();
  });

  it('forgets an answer under way when the game has gone back', async () => {
    await playing(second);
    await submit('Oslo');
    await loseConnection('POST', ANSWERS);

    await reconnect();
    await state(rest);
    await state(second);

    // No retry is left: close() checks that.
    await canAnswerAgain();
  });

  it('forgets an answer under way when the question is being read again', async () => {
    await playing(second);
    await submit('Oslo');
    await loseConnection('POST', ANSWERS);

    await reconnect();
    await state({ ...second, state: 'QUESTION_READING', question: beingRead() });
    await state(second);

    await canAnswerAgain();
  });

  it('forgets a refusal, also one that came before the state did', async () => {
    await playing(second);
    await submit('Oslo');
    await answer('POST', ANSWERS, { code: 'question_closed' }, 409);

    await reconnect();
    await state(second);

    expect(page.querySelector('[role=alert]')).toBeNull();
    await canAnswerAgain();
  });

  it('forgets a refusal when the question number has fallen', async () => {
    await playing(second);
    await submit('Oslo');
    await answer('POST', ANSWERS, { code: 'question_closed' }, 409);

    await state(rest);
    await state(second);

    await canAnswerAgain();
  });

  it('keeps sending through a lost connection that was nothing more', async () => {
    await playing(second);
    await submit('Oslo');
    await loseConnection('POST', ANSWERS);

    await reconnect();
    await state(second);

    expect(page.textContent).toContain(en.answer.retrying);
    const again = await retried();
    expect(again.request.body.answer).toEqual({ k1: ['a'] });
    again.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('still tells of a refusal when the question has closed meanwhile', async () => {
    await playing(second);
    await submit('Oslo');
    await answer('POST', ANSWERS, { code: 'question_closed' }, 409);

    await reconnect();
    await state({ ...second, state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });

    expect(page.textContent).toContain(en.result.tooLate);
  });
});

describe('What is chosen and not confirmed', () => {
  const DRAFT = `/api/games/${PIN}/draft`;
  const draft = async () => {
    const sent = await vi.waitFor(() => http.expectOne(DRAFT), { timeout: 3000 });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    return sent.request.body;
  };

  it('is kept on the server, also when it is taken back', async () => {
    await playing({ question: question(true) });

    await pick('Oslo');
    expect(await draft()).toEqual({ questionNumber: 1, answer: { k1: ['a'] } });
    await pick('Oslo');
    expect(await draft()).toEqual({ questionNumber: 1, answer: {} });

    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    http.expectNone(ANSWERS);
  });

  it('is still given to the server when the answer that followed a change is lost', async () => {
    await playing({ question: question(true) });
    await pick('Oslo');
    await draft();

    // Changed within the pause between drafts, and sent at once.
    await pick('Oslo');
    await submit('Bergen');
    await loseConnection('POST', ANSWERS);

    expect(await draft()).toEqual({ questionNumber: 1, answer: { k1: ['b'] } });
  });

  it('is not given to the server once that has the answer', async () => {
    await playing({ question: question(true) });
    await pick('Oslo');
    await draft();
    await pick('Oslo');
    await submit('Bergen');

    await answer('POST', ANSWERS, null, 204);

    await new Promise((resolve) => setTimeout(resolve, 1200));
    http.expectNone(DRAFT);
  });

  it('is still chosen after a reload', async () => {
    await playing();
    await pick('Bergen');
    await draft();
    close();

    useFakeSockets();
    await playing();

    expect(option('Bergen').getAttribute('aria-pressed')).toBe('true');
    expect(card('Bergen').textContent).toContain(en.answer.notSent);
    http.expectNone(ANSWERS);
  });

  it.each([
    [true, true],
    [undefined, false],
  ])('is told to have counted when the question closed (%s)', async (fromDraft, told) => {
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: ['b'] },
      fromDraft,
      result: { share: 0, points: 0 },
      solution: { k1: ['a'] },
    });

    const bergen = () =>
      [...page.querySelectorAll('.dc')].find((each) => each.textContent!.includes('Bergen'))!;
    await until(() => expect(bergen().textContent).toContain(en.answer.yours));
    expect(page.textContent!.includes(en.result.fromDraft)).toBe(told);
  });

  it('shows the choice that arrived as the answer, not a later one that did not', async () => {
    await playing({ question: question(true) });
    await pick('Oslo');
    await draft();
    // Changed at the last moment: this one never reaches the server.
    await pick('Bergen');

    await state({
      state: 'QUESTION_CLOSED',
      question: question(true),
      answer: { k1: ['a'] },
      fromDraft: true,
      result: { share: 0.5, points: 500 },
      solution: { k1: ['a', 'c'] },
    });

    const shown = (name: string) =>
      [...page.querySelectorAll('.dc')].find((each) => each.textContent!.includes(name))!;
    await until(() => expect(shown('Oslo').textContent).toContain(en.answer.yours));
    expect(shown('Bergen').textContent).not.toContain(en.answer.yours);
    expect(page.textContent).toContain(en.result.fromDraft);
    expect(en.result.fromDraft).toContain('last choice that arrived');
  });
});

describe('The options of a question', () => {
  it('have a box to tick only where several can be picked', async () => {
    await playing({ question: trueOrFalse });
    expect(page.querySelector('.dc .d-box')).toBeNull();

    await state({ state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });
    await state({ questionNumber: 2, question: question(true) });
    expect(page.querySelectorAll('.dc .d-box').length).toBe(3);
    const described = sendButton().getAttribute('aria-describedby')!;
    expect(page.querySelector(`#${described}`)!.textContent).toContain(en.answer.final);
    expect(sendButton().textContent!.trim()).toBe(en.answer.pickFirst);
  });
});

describe('After a question', () => {
  const solution = { k1: ['a', 'c'] };

  it.each([
    [{ k1: ['a', 'c'] }, { share: 1, points: 870 }, en.result.right, '+870'],
    [{ k1: ['b'] }, { share: 0, points: 0 }, en.result.wrong, en.result.correctOne],
    [undefined, { share: 0, points: 0 }, en.result.none, en.result.noAnswer],
  ])('tells the player of answer %j how it went', async (sent, result, title, text) => {
    await playing({
      state: 'QUESTION_CLOSED',
      question: question(true),
      answer: sent,
      result,
      solution,
      me: { nickname: 'Åsa', points: 3010, rank: 3 },
    });

    expect(heading()).toBe(title);
    expect(page.textContent).toContain(text);
    expect(page.textContent).toContain('3,010');
    expect(page.textContent).toContain(filled(en.result.place, { count: 3 }));
  });

  it.each(['en', 'sv'])('gives a player without points no place (%s)', async (language) => {
    const text = language === 'sv' ? sv : en;
    await playing({ me: { nickname: 'Åsa', points: 0, rank: 1 } });
    if (language === 'sv') {
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('sv', sv);
      translate.use('sv');
    }
    await state({ state: 'QUESTION_CLOSED', result: { share: 0, points: 0 } });

    expect(page.textContent).not.toContain(filled(text.result.place, { count: 3 }));
    expect(page.textContent).toContain(text.result.total);
  });

  it.each(['en', 'sv'])('says one point in the singular (%s)', async (language) => {
    const text = language === 'sv' ? sv : en;
    const one = { nickname: 'Åsa', points: 1, rank: 1 };
    await playing({ me: one });
    if (language === 'sv') {
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation('sv', sv);
      translate.use('sv');
      await render();
    }
    expect(page.textContent).toContain(text.game.pointOne);

    const result = { share: 1, points: 1 };
    await state({ state: 'QUESTION_CLOSED', answer: {}, result, me: one });
    expect(page.textContent).toContain(text.result.forQuestionOne);
    expect(page.textContent).toContain(text.result.totalOne);

    await state({ state: 'FINISHED', question: undefined, me: one });
    expect(page.textContent).toContain(text.game.pointOne);
    if (language === 'en') {
      expect(page.textContent).not.toContain('1 points');
    }
  });

  it('calls an answer that is right in part neither right nor wrong', async () => {
    await playing({
      state: 'QUESTION_CLOSED',
      question: question(true),
      answer: { k1: ['a'] },
      result: { share: 0.5, points: 400 },
      solution,
    });

    expect(heading()).toBe(en.result.partly);
    expect(page.textContent).toContain('+400');
    expect(page.textContent).toContain(en.result.correctOne);
  });

  it('shows everyone on the leaderboard and marks the own row in words', async () => {
    const leaderboard = [
      { rank: 1, nickname: 'Bo', points: 900, gained: 0 },
      { rank: 2, nickname: 'Åsa', points: 870, gained: 870 },
    ];
    await playing({ state: 'QUESTION_CLOSED', result: { share: 1, points: 870 }, answer: {} });
    expect(page.querySelector('app-standings')).toBeNull();

    await state({ state: 'LEADERBOARD', result: { share: 1, points: 870 }, leaderboard });

    const rows = [...page.querySelectorAll('app-standings li')];
    expect(rows.map((row) => row.querySelector('.name')!.textContent!.trim().split(/\s+/))).toEqual(
      [['Bo'], ['Åsa', en.game.you]],
    );
    expect(rows[1].querySelector('app-medal')!.textContent).toContain('2nd place');
  });

  it.each(['Bo', 'Bo Bo'])('marks only the row of exactly this nickname (%s)', async (nickname) => {
    const leaderboard = ['Bo', 'Bo Bo', 'Bo 1'].map((name) => ({
      rank: 1,
      nickname: name,
      points: 900,
      gained: 0,
    }));
    await playing({
      state: 'LEADERBOARD',
      me: { nickname, points: 900, rank: 1 },
      result: { share: 1, points: 900 },
      leaderboard,
    });

    const own = [...page.querySelectorAll('app-standings li.own .name .verbatim')];
    expect(own.map((name) => name.textContent)).toEqual([nickname]);
  });

  const standing = (rank: number, nickname: string, points: number) => ({
    rank,
    nickname,
    points,
    gained: 0,
  });
  const names = () =>
    [...page.querySelectorAll('app-standings li .name .verbatim')].map((each) => each.textContent);
  const finished = (mine: typeof me, leaderboard: ReturnType<typeof standing>[]) =>
    playing({ state: 'FINISHED', question: undefined, me: mine, leaderboard });

  it('names the three first at the end, and the player below them', async () => {
    await finished({ nickname: 'Åsa', points: 100, rank: 5 }, [
      standing(1, 'Bo', 900),
      standing(1, 'Cy', 900),
      standing(3, 'Di', 500),
      standing(4, 'Ed', 300),
      standing(5, 'Åsa', 100),
    ]);

    expect(names()).toEqual(['Bo', 'Cy', 'Di', 'Åsa']);
    const places = [...page.querySelectorAll('app-standings li .rank')];
    expect(places.map((place) => place.textContent!.replace(/\D/g, '')[0])).toEqual([
      '1',
      '1',
      '3',
      '5',
    ]);
    expect(page.querySelector('app-standings li.own')!.textContent).toContain('100');
  });

  it('does not name a winner twice', async () => {
    await finished({ nickname: 'Åsa', points: 870, rank: 2 }, [
      standing(1, 'Bo', 900),
      standing(2, 'Åsa', 870),
    ]);

    expect(names()).toEqual(['Bo', 'Åsa']);
  });

  it('names nobody where nobody scored', async () => {
    await finished({ nickname: 'Åsa', points: 0, rank: 1 }, [
      standing(1, 'Åsa', 0),
      standing(1, 'Bo', 0),
    ]);

    expect(heading()).toBe(en.final.over);
    expect(page.querySelector('app-standings')).toBeNull();
  });

  it('does not tell who won before the game is finished', async () => {
    await playing({ state: 'QUESTION_CLOSED', result: { share: 1, points: 870 }, answer: {} });

    expect(page.querySelector('app-player-final')).toBeNull();
  });

  it('keeps the result while the leaderboard shows, and goes on to the next question', async () => {
    await playing({ state: 'QUESTION_CLOSED', result: { share: 1, points: 870 }, answer: {} });

    await state({ state: 'LEADERBOARD', result: { share: 1, points: 870 }, answer: {} });
    expect(heading()).toBe(en.result.right);
    await state({ questionNumber: 2 });

    expect(asked()).toBe('Capitals?');
    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(page.querySelector('h1'));
  });

  it('tells a player who joined late to wait for the next question', async () => {
    await playing({ playing: false });

    expect(heading()).toBe(filled(en.player.late.title, { name: me.nickname }));
    expect(page.textContent).toContain(en.player.late.text);
    expect(options()).toEqual([]);
  });

  it('keeps the final screen when the server removes the game', async () => {
    await playing({ state: 'FINISHED', question: undefined, me: { ...me, points: 9, rank: 3 } });
    const title = filled(en.final.placed, { place: '3rd' });
    expect(heading()).toBe(title);

    socket().receive('ERROR\nmessage:game_not_found\n\n');
    await render();

    expect(heading()).toBe(title);
    expect(page.textContent).not.toContain(en.game.lost);
  });

  it('brings the typed nickname back when the game of a kept token is over', async () => {
    await open('/play');
    localStorage.setItem(TOKEN_KEY, 'old');
    for (const [field, value] of [
      ['#pin', PIN],
      ['#nickname', 'Åsa'],
    ]) {
      const input = page.querySelector<HTMLInputElement>(field)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    await press(en.join.submit);
    await render();
    socket().readyState = 1;
    socket().onopen!();
    socket().receive('ERROR\nmessage:game_not_found\n\n');
    await render();

    expect(page.textContent).toContain(en.join.earlierOver);
    expect(page.querySelector<HTMLInputElement>('#nickname')!.value).toBe('Åsa');
    expect(button(en.join.submit)).toBeTruthy();
  });
});

describe('The time to read', () => {
  const reading = { state: 'QUESTION_READING', question: beingRead() } as const;

  it('shows the question alone, and says that one can answer soon', async () => {
    await playing(reading);

    expect(asked()).toBe('Capitals?');
    expect(page.textContent).toContain(en.game.answersComing);
    // The options keep their room, without their words, and take no press.
    expect(options().map((o) => o.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    expect(page.textContent).not.toContain('Oslo');
    // The clock has its room, unseen, so that nothing moves when it starts.
    expect(page.querySelector('[role=timer]')!.closest('.unseen')).not.toBeNull();
    // Nothing that the options would push away.
    expect(page.querySelector('app-language-choice')).toBeNull();
    // The button has its room, unseen, so that nothing moves when the options appear.
    expect(sendButton().classList).toContain('unseen');
  });

  /** How much of a bar is filled, in percent. */
  const filled = (bar: string) =>
    parseFloat(
      page.querySelector<HTMLElement>(`${bar} span`)!.style.getPropertyValue('--share') || 'NaN',
    );

  it('fills a bar, by the time left as the server told it, until it is full', async () => {
    let now = Date.parse('1999-01-01');
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    // Joined late, or back after a reload: 3 of 8 seconds are left.
    await playing({
      ...reading,
      question: { ...beingRead(), readingTimeMillis: 8000, readingTimeLeftMillis: 3000 },
    });
    const bar = 'app-answers-coming app-timeline';
    expect(filled(bar)).toBe(62.5);

    now += 1500;
    await vi.waitFor(() => expect(filled(bar)).toBe(81.25));
    now += 5000;
    await vi.waitFor(() => expect(filled(bar)).toBe(100));

    // Not the line of the clock, which empties.
    expect(page.querySelector(bar)!.classList).toContain('filling');
    await state({});
    expect(page.querySelector(bar)).toBeNull();
    expect(page.querySelector('app-timeline')!.classList).not.toContain('filling');
    expect(filled('app-timeline')).toBe(100);
  });

  it('gives the options and the clock under the same heading', async () => {
    await playing(reading);
    const shown = page.querySelector('h1');

    await state({});

    expect(page.querySelector('h1')).toBe(shown);
    expect(options()).toHaveLength(3);
    expect(page.querySelector('[role=timer]')!.closest('.unseen')).toBeNull();
    expect(page.textContent).not.toContain(en.game.answersComing);
  });

  it('sends a pick one answer with the button, as soon as the options are there', async () => {
    await playing(reading);
    await state({ question: question(false) });

    await submit('Bergen');

    const sent = request('POST', ANSWERS);
    expect(sent.request.body).toEqual({ questionNumber: 1, answer: { k1: ['b'] } });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('takes no press at once when the reading of the next one was missed for long', async () => {
    await playing();
    // The connection was away: from the options of one question to the reading of the next.
    await state({ ...reading, questionNumber: 2 });
    await state({ questionNumber: 2 });

    await submit('Oslo');

    // Nothing is sent: close() checks that.
    expect(options()[0].getAttribute('aria-disabled')).toBe('true');
    await pause();
  });
});

describe('Options that have just appeared', () => {
  /** A state with its options, and no time to look at them. */
  async function appear(next: Partial<GameState>): Promise<void> {
    await state(next);
    skipped -= GLANCE;
  }
  const reading = { state: 'QUESTION_READING', question: beingRead() } as const;
  const tap = async (button: HTMLElement) => {
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    button.click();
    await render();
  };

  it.each([
    ['pick one', question(false), 'Oslo'],
    ['true or false', trueOrFalse, 'True'],
  ])('choose nothing on a press at once, and look ready (%s)', async (_, shown, text) => {
    await playing(reading);
    await appear({ question: shown });

    await tap(option(text));

    // Nothing is sent: close() checks that.
    expect(option(text).getAttribute('aria-disabled')).toBe('false');
    expect(option(text).getAttribute('aria-pressed')).toBe('false');
    glance();
    await tap(option(text));
    expect(option(text).getAttribute('aria-pressed')).toBe('true');
    await tap(sendButton());
    request('POST', ANSWERS).flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('take no press that began before they had been there, however late it ends', async () => {
    await playing(reading);
    // The finger goes down on the dots, and is lifted over an option.
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await appear({});
    glance();

    await submit('Oslo');

    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');
    await tap(option('Oslo'));
    expect(option('Oslo').getAttribute('aria-pressed')).toBe('true');
  });

  it('take nothing from a finger that drums, until it has paused', async () => {
    await playing(reading);
    const dots = () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    dots();
    await appear({});

    // Every 150 ms, long past the moment: each press follows too soon on an ignored one.
    for (let beat = 0; beat < 5; beat++) {
      skipped += GLANCE / 2;
      await tap(option('Oslo'));
    }
    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');

    skipped += GLANCE;
    await tap(option('Oslo'));
    expect(option('Oslo').getAttribute('aria-pressed')).toBe('true');
  });

  it.each(['click', 'pointercancel'])(
    'judge a click without a press of its own by its own time, after a %s',
    async (ending) => {
      await playing(reading);
      // A press that began while reading, and ended on the dots or became a scroll.
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      document.body.dispatchEvent(new Event(ending, { bubbles: true }));
      await appear({});
      glance();
      glance();

      await pick('Oslo');

      expect(option('Oslo').getAttribute('aria-pressed')).toBe('true');
    },
  );

  it('take no held key, neither its first press nor the ones it repeats', async () => {
    await playing(reading);
    await appear({});
    const key = (repeat: boolean) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat,
        bubbles: true,
        cancelable: true,
      });
      option('Oslo').dispatchEvent(event);
      return event;
    };

    key(false);
    glance();
    // A repeat is stopped before it presses anything.
    expect(key(true).defaultPrevented).toBe(true);
    await pick('Oslo');

    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');
  });

  it('can be picked among several only after a moment, and so can Send', async () => {
    await playing(reading);
    await appear({ question: question(true) });

    await tap(option('Oslo'));
    expect(option('Oslo').getAttribute('aria-pressed')).toBe('false');
    glance();
    await tap(option('Oslo'));
    expect(option('Oslo').getAttribute('aria-pressed')).toBe('true');
    // A new reading of the clock: as if the options had only just appeared.
    skipped -= 2 * GLANCE;
    await tap(sendButton());
    // Nothing is sent until a press after a pause.
    http.expectNone(ANSWERS);
    skipped += 2 * GLANCE;
    glance();
    await tap(sendButton());
    request('POST', ANSWERS).flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });
});

describe('A question by its timing', () => {
  const clock = () => page.querySelector('[role=timer], app-timeline');

  it('has no clock without a time limit, and says that there is none', async () => {
    await playing({ question: untimed() });

    expect(clock()).toBeNull();
    expect(page.textContent).toContain(en.game.noTimeLimit);
    expect(page.textContent).not.toContain(en.game.noSpeedBonus);
  });

  it('says that speed gives no extra points, already while the question is read', async () => {
    await playing({ state: 'QUESTION_READING', question: { ...beingRead(), timing: 'limit' } });
    expect(page.textContent).toContain(en.game.noSpeedBonus);

    await state({ question: { ...question(), timing: 'limit' } });
    expect(page.textContent).toContain(en.game.noSpeedBonus);
    expect(page.querySelector('[role=timer]')).not.toBeNull();
  });

  it('says nothing of it when faster answers score more', async () => {
    await playing();

    expect(page.textContent).not.toContain(en.game.noSpeedBonus);
    expect(page.textContent).not.toContain(en.game.noTimeLimit);
  });

  it('does not say that time ran out when there was no limit', async () => {
    await playing({ question: untimed() });
    await state({
      state: 'QUESTION_CLOSED',
      question: untimed(),
      solution: { k1: ['a'] },
      result: { share: 0, points: 0 },
    });

    expect(heading()).toBe(en.result.noneNoLimit);
    expect(page.textContent).not.toContain(en.result.none);
    expect(page.querySelector('.verdict use')!.getAttribute('href')).not.toContain('clock');
  });
});

describe('An info page on a phone', () => {
  const sheet = (words: string) => ({
    rows: [[{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: words }] }]],
    asks: [],
  });
  const info = (next: Partial<GameState> = {}, number = 1): Partial<GameState> => ({
    state: 'PAGE',
    questionNumber: 1,
    question: undefined,
    playing: undefined,
    page: { number, count: 2, design: sheet(`Part ${number}`) },
    ...next,
  });

  it('shows the page, and that the host goes on', async () => {
    await playing(info());

    await until(() => expect(asked()).toBe('Part 1'));
    expect(heading()).toBe(en.game.infoPage);
    expect(page.textContent).toContain(en.game.hostGoesOn);
    expect(page.textContent).not.toContain(filled(en.game.questionOf, { number: 1, count: 2 }));
    expect(page.querySelector('.d-press, .bar button')).toBeNull();
  });

  it('takes the focus to each new page', async () => {
    await playing(info());
    await until(() => expect(asked()).toBe('Part 1'));

    await state(info({}, 2));
    await until(() => expect(asked()).toBe('Part 2'));
    await until(() => expect(document.activeElement).toBe(page.querySelector('h1')));
  });

  it('is shown to one who joins during it', async () => {
    await playing({ state: 'LOBBY', questionNumber: 0, question: undefined });
    await state(info({ questionNumber: 0 }));

    await until(() => expect(asked()).toBe('Part 1'));
    expect(heading()).toBe(en.game.infoPage);
  });

  it('is shown also to one who was late for the question before', async () => {
    await playing({ playing: false });
    expect(heading()).toBe(filled(en.player.late.title, { name: 'Åsa' }));

    await state(info());
    await until(() => expect(asked()).toBe('Part 1'));
  });

  it('ends the sending of an answer that was on its way', async () => {
    await playing();
    await submit('Oslo');
    await loseConnection('POST', ANSWERS);

    await state(info());
    await new Promise((resolve) => setTimeout(resolve, RETRY + 100));
    http.expectNone(ANSWERS);
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(sessionStorage.getItem(`sunquizzed.answer.${PIN}`)).toBeNull();

    await state({ questionNumber: 2 });
    await until(() => expect(options()).toHaveLength(3));
    expect(page.textContent).not.toContain(en.answer.arrived);
    await submit('Bergen');
    expect(request('POST', ANSWERS).request.body.questionNumber).toBe(2);
  });

  it('forgets the answer when a restarted game comes back on the page before', async () => {
    await playing({ questionNumber: 2 });
    await submit('Oslo');
    await answer('POST', ANSWERS, null, 204);

    socket().close();
    await render();
    await state(info({ questionNumber: 1 }));
    await state({ questionNumber: 2 });

    await until(() => expect(options()).toHaveLength(3));
    expect(page.textContent).not.toContain(en.answer.arrived);
  });

  it.each([
    [2, true, en.result.lastPage],
    [2, false, en.result.last],
    [1, true, en.game.hostGoesOn],
    [1, false, en.result.next],
  ])('says after question %i of 2 what comes (a page: %s)', async (number, nextPage, words) => {
    await playing({
      state: 'QUESTION_CLOSED',
      questionNumber: number,
      nextPage,
      result: { share: 1, points: 900 },
      solution: { k1: ['a'] },
    });

    await until(() => expect(page.textContent).toContain(words));
  });
});
