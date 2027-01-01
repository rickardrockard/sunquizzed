import { vi } from 'vitest';
import en from '../../../public/i18n/en.json';
import hostTexts from './texts.en.json';
import { AnswerGroup, GameState } from '../game/game-state';
import { SETTLE } from '../game/settle';
import {
  answer,
  button,
  close,
  http,
  open,
  page,
  press,
  render,
  request,
  signedIn,
} from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { freeText, question } from '../testing/questions';
import texts from './texts.en.json';

const PIN = '482913';
const RULINGS = `/api/games/${PIN}/rulings`;
const ADVANCE = `/api/games/${PIN}/advance`;
const judging = texts.judging;

const group = (key: string, count = 1, correct?: boolean): AnswerGroup => ({
  key,
  text: key.toUpperCase(),
  count,
  ...(correct !== undefined && { correct }),
});

const rows = () => [...page.querySelectorAll('app-judging-list .list li')];
const shown = () => rows().map((row) => row.querySelector('.answer')!.textContent);
const counts = () =>
  rows().map((row) => row.querySelector('.count [aria-hidden]')!.textContent!.trim());
const choice = (nth: number, name: 'right' | 'wrong') =>
  rows()[nth].querySelector<HTMLButtonElement>(`button.${name}`)!;
const pressed = (nth: number) =>
  ['right', 'wrong'].filter(
    (name) => choice(nth, name as 'right').getAttribute('aria-pressed') === 'true',
  );
async function rule(nth: number, name: 'right' | 'wrong'): Promise<void> {
  choice(nth, name).click();
  await render();
}
const text = () => page.textContent!.replace(/\s+/g, ' ');

let revision = 0;
async function state(groups: AnswerGroup[], next: Partial<GameState> = {}): Promise<void> {
  await send({
    revision: ++revision,
    role: 'host',
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: freeText(),
    players: [],
    playerCount: 8,
    answers: { received: 3, expected: 8, groups },
    ...next,
  });
}

async function connected(url: string): Promise<void> {
  localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'host-token');
  await open(url);
  await accept();
}

const judgingPage = () => connected(`/host/${PIN}/answers`);
const hostScreen = () => connected(`/host/${PIN}`);

const solution = { k1: { texts: [] } };
const closed: Partial<GameState> = { state: 'QUESTION_CLOSED', solution };

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, SETTLE + 50));
  await render();
};

beforeAll(() => {
  // jsdom has no dialogs.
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
  revision = 0;
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('The judging page', () => {
  it('lists each answer with how many gave it, and adds new ones at the end', async () => {
    await judgingPage();
    await state([group('oslo', 2), group('bergen')]);
    const first = rows()[0];
    await state([group('oslo', 3), group('bergen'), group('umeå')]);

    expect(shown()).toEqual(['OSLO', 'BERGEN', 'UMEÅ']);
    expect(counts()).toEqual(['×3', '×1', '×1']);
    expect(rows()[0]).toBe(first);

    // One that only a removed player gave keeps its place, so that nothing moves up.
    await state([group('oslo', 3), group('umeå')]);
    expect(shown()).toEqual(['OSLO', 'BERGEN', 'UMEÅ']);
    expect(counts()).toEqual(['×3', '×0', '×1']);
    expect(choice(1, 'right').getAttribute('aria-disabled')).toBe('true');
  });

  it('rules on an answer in one press, and changes it in another', async () => {
    await judgingPage();
    await state([group('oslo')]);
    await rule(0, 'right');

    const sent = request('POST', RULINGS);
    expect(sent.request.headers.get('Game-Token')).toBe('host-token');
    expect(sent.request.body).toEqual({
      questionNumber: 1,
      rulings: [{ key: 'oslo', correct: true }],
    });
    expect(pressed(0)).toEqual(['right']);

    // Changed before the first has been answered: it goes after it, so that it is the last.
    await rule(0, 'wrong');
    expect(pressed(0)).toEqual(['wrong']);
    http.expectNone(RULINGS);
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    const second = request('POST', RULINGS);
    expect(second.request.body.rulings).toEqual([{ key: 'oslo', correct: false }]);
    second.flush(null, { status: 204, statusText: 'No Content' });
    await state([group('oslo', 1, false)], closed);
    expect(pressed(0)).toEqual(['wrong']);

    // What the server says from then on counts, also against what was pressed here.
    await state([group('oslo', 1, true)], closed);
    expect(pressed(0)).toEqual(['right']);
  });

  it('shows the state again, and says why, when a ruling does not get through', async () => {
    await judgingPage();
    await state([group('oslo')]);
    await rule(0, 'right');
    request('POST', RULINGS).error(new ProgressEvent('error'));
    await render();

    expect(pressed(0)).toEqual([]);
    expect(text()).toContain(en.errors.noAnswer);
  });

  it('asks before the rest are wrong, and means only those that it named', async () => {
    await judgingPage();
    await state([group('oslo', 1, true), group('bergen'), group('umeå')]);
    await press(judging.rest);
    http.expectNone(RULINGS);
    const named = () => [...page.querySelectorAll('dialog li')].map((each) => each.textContent);
    expect(named()).toEqual(['BERGEN', 'UMEÅ']);

    await state([group('oslo', 1, true), group('bergen'), group('umeå'), group('molde')]);
    expect(named()).toEqual(['BERGEN', 'UMEÅ']);
    await press(judging.restConfirm);

    expect(request('POST', RULINGS).request.body).toEqual({
      questionNumber: 1,
      rulings: [
        { key: 'bergen', correct: false },
        { key: 'umeå', correct: false },
      ],
    });
    expect(pressed(3)).toEqual([]);
  });

  it('takes no press at once when another question has taken the place of this one', async () => {
    await judgingPage();
    await state([group('oslo')]);
    await state([group('paris')], { questionNumber: 2 });
    expect(shown()).toEqual(['PARIS']);

    await rule(0, 'right');
    http.expectNone(RULINGS);
    await settle();
    await rule(0, 'right');
    expect(request('POST', RULINGS).request.body.questionNumber).toBe(2);
  });

  it('has nothing to judge in another kind of question', async () => {
    await judgingPage();
    await send({
      revision: 1,
      role: 'host',
      state: 'QUESTION_OPEN',
      questionNumber: 1,
      question: question(),
      answers: { received: 0, expected: 8 },
    });

    expect(text()).toContain(judging.nothing.title);
  });

  it('asks for a login where this browser is not yet the host, and leads back', async () => {
    signedIn(null);
    await open(`/host/${PIN}/answers`);

    expect(page.querySelector('a[href^="/api/login"]')!.getAttribute('href')).toContain(
      encodeURIComponent(`/host/${PIN}/answers`),
    );
  });
});

describe('A free text question on the host’s screen', () => {
  const next = () => page.querySelector<HTMLButtonElement>('button.go')!;

  const list = () => page.querySelector('app-judging-list');
  const phone = () => button(judging.phone);

  it('shows only how many have answered while open, and the phone only when asked for', async () => {
    await hostScreen();
    await state([group('oslo'), group('bergen')]);

    expect(text()).not.toContain(`/host/${PIN}/answers`);
    expect(page.querySelector('.judge app-qr-code')).toBeNull();
    expect(text()).not.toContain(judging.waits.replace('{{count}}', '2'));
    expect(phone().getAttribute('aria-expanded')).toBe('false');

    await press(judging.phone);
    expect(text()).toContain(`/host/${PIN}/answers`);
    expect(page.querySelector('.judge app-qr-code')).not.toBeNull();
    expect(text()).not.toContain('OSLO');
    expect(text()).not.toContain(judging.waits.replace('{{count}}', '2'));
    expect(list()).toBeNull();

    // The next question starts without it.
    await state([group('paris')], { questionNumber: 2 });
    expect(text()).not.toContain(`/host/${PIN}/answers`);
  });

  it('opens the list by itself when the question closes, and only once', async () => {
    await hostScreen();
    await state([group('oslo')]);
    expect(list()).toBeNull();
    await state([group('oslo')], closed);

    expect(shown()).toEqual(['OSLO']);
    expect(text()).toContain(judging.oneHolds);
    await settle();
    await press(judging.close);
    expect(list()).toBeNull();
    // What the server says next does not bring it back.
    await state([group('oslo'), group('bergen')], closed);
    expect(list()).toBeNull();
    expect(next().getAttribute('aria-disabled')).toBe('true');
    next().click();
    http.expectNone(ADVANCE);
    await press(judging.open);
    expect(shown()).toEqual(['OSLO', 'BERGEN']);
  });

  it('takes no press at once when it has opened by itself', async () => {
    await hostScreen();
    await state([group('oslo')]);
    await state([group('oslo')], closed);

    await rule(0, 'right');
    await press(judging.rest);
    await press(judging.close);
    http.expectNone(RULINGS);
    expect(page.querySelectorAll('dialog')).toHaveLength(1);
    await settle();
    await rule(0, 'right');
    request('POST', RULINGS);
  });

  it('stays when the last is judged, with a button that closes it', async () => {
    await hostScreen();
    await state([group('oslo')], closed);
    await settle();
    await rule(0, 'right');
    await answer('POST', RULINGS, null, 204);
    await state([group('oslo', 1, true)], closed);

    expect(shown()).toEqual(['OSLO']);
    expect(next().getAttribute('aria-disabled')).toBe('false');
    expect(text()).not.toContain(judging.oneHolds);
    expect(list()!.textContent).not.toContain(judging.rest);
    await press(judging.done);
    expect(page.querySelector('dialog')).toBeNull();
    button(hostTexts.host.toLeaderboard);
  });

  it('opens nothing when no answer waits', async () => {
    await hostScreen();
    await state([group('oslo', 1, true)]);
    await state([group('oslo', 1, true)], closed);

    expect(list()).toBeNull();
  });

  it('waits for the host to be done with another dialog', async () => {
    await hostScreen();
    await state([group('oslo')]);
    await press(hostTexts.host.players);
    await state([group('oslo')], closed);
    expect(list()).toBeNull();

    page.querySelector('dialog')!.close();
    await render();
    expect(shown()).toEqual(['OSLO']);
  });
});

describe('Judging plain fields of a design', () => {
  it('names the field, and sends the ask with the ruling', async () => {
    await judgingPage();
    const design = {
      rows: [
        [
          {
            id: 'a',
            blocks: [
              { id: 't', block: 'text', text: 'Two towns' },
              { id: 'f1', block: 'field' },
            ],
          },
          { id: 'b', blocks: [{ id: 'f2', block: 'field' }] },
        ],
      ],
      asks: [
        { id: 'k1', do: 'type', blocks: ['f1'] },
        { id: 'k2', do: 'type', blocks: ['f2'] },
      ],
    };
    await state(
      [
        { ...group('oslo'), ask: 'k1' },
        { ...group('oslo'), ask: 'k2' },
      ],
      { question: { design, timing: 'none', maxPoints: 1 } },
    );
    expect(page.querySelector('h1')!.textContent).toContain('Two towns');
    expect(rows()).toHaveLength(2);
    // By the host's words where there are any, and not written together with the answer.
    expect(shown()[0]!.replace(/\s+/g, ' ').trim()).toBe('OSLO Two towns');
    expect(rows()[1].textContent).toContain('Field 2');

    await rule(1, 'right');
    expect(request('POST', RULINGS).request.body.rulings).toEqual([
      { key: 'oslo', ask: 'k2', correct: true },
    ]);
    expect(pressed(0)).toEqual([]);
  });
});
