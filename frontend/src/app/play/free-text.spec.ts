import en from '../../../public/i18n/en.json';
import design from '../game/design/texts.en.json';
import { GameState } from '../game/game-state';
import { answer, button, close, http, open, page, press, render, until } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { freeText } from '../testing/questions';

const PIN = '482913';
const ANSWERS = `/api/games/${PIN}/answers`;
const me = { nickname: 'Åsa', points: 0, rank: 1 };
const solution = { k1: { texts: ['Oslo'] } };

const field = () => page.querySelector<HTMLInputElement>('#field-f')!;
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
  // A phone fetches the part that shows a design.
  await until(() => expect(page.querySelector('app-design-field')).not.toBeNull());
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
  // The server tidies the spaces.
  it('sends what was typed once', async () => {
    await playing();
    expect(button(design.parts.typeFirst).getAttribute('aria-disabled')).toBe('true');
    await write('  oslo   city ');
    await glance();
    await press(en.answer.send);
    enter();
    await render();

    const sent = http.expectOne(ANSWERS);
    expect(sent.request.body).toEqual({ questionNumber: 1, answer: { k1: '  oslo   city ' } });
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

  it('goes to the next field on Enter when more is written, and sends nothing', async () => {
    const { design: one, ...question } = freeText();
    const [area] = one.rows[0];
    await playing({
      question: {
        ...question,
        design: {
          rows: [[{ ...area, blocks: [...area.blocks, { id: 'g', block: 'field' }] }]],
          asks: [...one.asks, { id: 'k2', do: 'type', blocks: ['g'] }],
        },
      },
    });
    const fields = [...page.querySelectorAll('input')];
    fields[0].focus();
    await write('Oslo');
    await glance();
    enter();
    await render();

    expect(document.activeElement).toBe(fields[1]);
    http.expectNone(ANSWERS);
    // What is written is kept on the server until it is sent.
    await answer('PUT', `/api/games/${PIN}/draft`, null, 204);
  });

  it('takes no more than 100 characters', async () => {
    await playing();

    expect(field().maxLength).toBe(100);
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
    await state({ state: 'QUESTION_CLOSED', answer: { k1: 'Kristiania' }, solution });

    expect(page.querySelector('h1')!.textContent).toContain(en.result.pending);
    // Nothing is said of what is right while the answer may yet be accepted.
    expect(text()).toContain('Kristiania');
    expect(text()).not.toContain('Oslo');

    await state({
      state: 'LEADERBOARD',
      answer: { k1: 'Kristiania' },
      solution: { k1: { texts: ['Oslo', 'Kristiania'] } },
      result: { share: 1, points: 800 },
    });
    expect(page.querySelector('h1')!.textContent).toContain(en.result.right);
    expect(text()).toContain(en.result.correctOne);
  });
});
