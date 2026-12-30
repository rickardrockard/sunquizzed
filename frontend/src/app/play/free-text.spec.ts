import en from '../../../public/i18n/en.json';
import { GameState } from '../game/game-state';
import { answer, button, close, http, open, page, press, render } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { freeText } from '../testing/questions';

const PIN = '482913';
const ANSWERS = `/api/games/${PIN}/answers`;
const me = { nickname: 'Åsa', points: 0, rank: 1 };
const solution = { block: 'text-match', accepted: ['Oslo'] };

const field = () => page.querySelector<HTMLInputElement>('#live-answer')!;
const text = () => page.textContent!.replace(/\s+/g, ' ');

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: freeText(),
    playing: true,
    playerCount: 3,
    me,
    ...next,
  });
}

async function playing(next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(`sunquizzed.token.player.${PIN}`, 'secret');
  await open(`/play/${PIN}`);
  await accept();
  await state(next);
}

/** Written at once, as fast as the options appear: typing presses nothing. */
async function write(value: string): Promise<void> {
  field().value = value;
  field().dispatchEvent(new Event('input'));
  await render();
}

/** The options take no press for a moment after they appear. */
const glance = () => new Promise((resolve) => setTimeout(resolve, 350));

function enter(init: KeyboardEventInit = {}): void {
  field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }));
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

describe('Answering with free text', () => {
  it('sends what was typed once, tidied', async () => {
    await playing();
    expect(button(en.answer.send).getAttribute('aria-disabled')).toBe('true');
    await write('  oslo   city ');
    await glance();
    await press(en.answer.send);
    enter();
    await render();

    const sent = http.expectOne(ANSWERS);
    expect(sent.request.body).toEqual({ questionNumber: 1, answer: { text: 'oslo city' } });
    expect(field().readOnly).toBe(true);
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    expect(text()).toContain(en.answer.arrived);
    expect(field().value).toContain('oslo');
  });

  it('sends on Enter, but not while the keyboard is composing a word', async () => {
    await playing();
    await write('Oslo');
    await glance();
    enter({ isComposing: true });
    http.expectNone(ANSWERS);

    enter();
    await render();
    await answer('POST', ANSWERS, null, 204);
    expect(text()).toContain(en.answer.arrived);
  });

  it('does not send more than 100 characters, and says so', async () => {
    await playing();
    await write('a'.repeat(101));
    await glance();
    await press(en.answer.send);

    http.expectNone(ANSWERS);
    expect(text()).toContain(en.answer.tooLong.replace('{{max}}', '100'));
  });

  it('keeps what was typed through a reload', async () => {
    await playing();
    await write('Osl');
    close();

    useFakeSockets();
    await playing();

    expect(field().value).toBe('Osl');
    http.expectNone(ANSWERS);
  });

  it('does not take what was typed for one question to the next', async () => {
    await playing();
    await write('Osl');
    await state({ questionNumber: 2 });

    expect(field().value).toBe('');
  });

  it('says that the host is judging, and then what became of the answer', async () => {
    await playing();
    await state({ state: 'QUESTION_CLOSED', answer: { text: 'Kristiania' }, solution });

    expect(page.querySelector('h1')!.textContent).toContain(en.result.pending);
    expect(text()).toContain('Kristiania');
    expect(text()).toContain('Oslo');

    await state({
      state: 'LEADERBOARD',
      answer: { text: 'Kristiania' },
      solution: { ...solution, accepted: ['Oslo', 'Kristiania'] },
      result: { share: 1, points: 800 },
    });
    expect(page.querySelector('h1')!.textContent).toContain(en.result.right);
    expect(text()).toContain(en.result.accepted);
  });
});
