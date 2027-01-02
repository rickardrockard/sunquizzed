import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import en from '../../../../public/i18n/en.json';
import { provideTranslations } from '../../i18n/provide-translations';
import { close, http, open, page, render, request, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { GameState, LiveQuestion } from '../game-state';
import { GLANCE } from '../settle';
import { Design, DesignBlock } from './design';
import { DesignView } from './design-view';

const PIN = '482913';
const ANSWERS = `/api/games/${PIN}/answers`;

const text = (id: string, words: string): DesignBlock => ({ id, block: 'text', text: words });
const picture: DesignBlock = {
  id: 'p',
  block: 'media',
  file: 'fyr.jpg',
  width: 1600,
  height: 1200,
};

function design(pick: 'one' | 'many' = 'one'): Design {
  return {
    rows: [
      [{ id: 'a1', blocks: [text('q', 'Which are capitals?')] }],
      [
        { id: 'a2', blocks: [picture] },
        { id: 'a3', blocks: [text('b1', 'Oslo'), text('b2', 'Bergen'), text('b3', 'Riga')] },
      ],
    ],
    asks: [{ id: 'k1', do: 'click', blocks: ['b1', 'b2', 'b3'], pick }],
  };
}

const question = (shown: Design): LiveQuestion => ({
  design: shown,
  timing: 'none',
  maxPoints: 1000,
});

const answers = () => [...page.querySelectorAll<HTMLButtonElement>('.d-press')];
const cards = () => [...page.querySelectorAll('.dc')];
const words = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

/** Time skipped, so that answers that have just appeared have been there long enough to press. */
let skipped = 0;
let revision = 0;

async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: question(design()),
    playing: true,
    playerCount: 3,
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
  // A phone fetches the part that shows a design.
  await until(() => expect(cards().length).toBeGreaterThan(0));
}

async function press(index: number): Promise<void> {
  answers()[index].click();
  await render();
}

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('A design on a phone', () => {
  afterEach(() => close());

  it('chooses at a press, changes at another, and sends one answer with the button', async () => {
    await taking('player');
    expect(answers().map(words)).toEqual(['A Oslo', 'B Bergen', 'C Riga']);
    const button = () => page.querySelector<HTMLButtonElement>('.bar .button.big')!;
    expect(button().textContent!.trim()).toBe(en.answer.pickOne);
    expect(button().getAttribute('aria-disabled')).toBe('true');

    await press(2);
    await press(1);
    expect(answers().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ]);
    expect(words(cards()[1])).toContain(en.answer.notSent);
    http.expectNone(ANSWERS);
    expect(button().textContent!.trim()).toBe(en.answer.send);
    button().click();
    await render();

    const sent = request('POST', ANSWERS);
    expect(sent.request.body).toMatchObject({ answer: { k1: ['b2'] } });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    expect(answers()[1].getAttribute('aria-pressed')).toBe('true');
    expect(words(cards()[1])).toContain(en.answer.yours);
    expect(words(cards()[1])).not.toContain(en.answer.notSent);
    expect(answers()[0].getAttribute('aria-disabled')).toBe('true');
  });

  it('sends several with a button, in the order of the design', async () => {
    await taking('player', { question: question(design('many')) });
    const button = () => page.querySelector<HTMLButtonElement>('.bar .button.big')!;
    expect(page.textContent).toContain(en.answer.selectAll);
    expect(button().getAttribute('aria-disabled')).toBe('true');

    await press(2);
    await press(0);
    await press(1);
    await press(1);
    expect(answers().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true']);

    button().click();
    await render();
    expect(request('POST', ANSWERS).request.body).toMatchObject({ answer: { k1: ['b1', 'b3'] } });
  });

  it('keeps the room of hidden answers, which take no press', async () => {
    const hidden = design();
    hidden.rows[1][1].blocks = ['b1', 'b2', 'b3'].map((id) => ({
      id,
      block: 'text',
      hidden: true,
    }));
    await taking('player', {
      state: 'QUESTION_READING',
      question: { ...question(hidden), readingTimeMillis: 3000, readingTimeLeftMillis: 3000 },
    });

    expect(cards()).toHaveLength(3);
    expect(cards().every((card) => card.classList.contains('d-hidden'))).toBe(true);
    expect(page.textContent).toContain(en.game.answersComing);
    await press(0);
    // Nothing was sent: http.verify would tell.
  });

  it('marks what was right and the own answer once closed', async () => {
    await taking('player', {
      state: 'QUESTION_CLOSED',
      solution: { k1: ['b1'] },
      answer: { k1: ['b2'] },
      result: { share: 0, points: 0 },
    });

    expect(words(cards()[0])).toContain(en.result.correctOne);
    expect(words(cards()[1])).toContain(en.result.wrong);
    expect(words(cards()[1])).toContain(en.answer.yours);
    expect(words(cards()[2])).toBe('C Riga');
  });
});

/** Which country, and which capitals: two groups to choose from. */
function groups(): Design {
  return {
    rows: [
      [{ id: 'a1', blocks: [text('t1', 'Which country?')] }],
      [{ id: 'a2', blocks: [text('b1', 'Norway'), text('b2', 'Sweden')] }],
      [
        {
          id: 'a3',
          blocks: [
            text('c1', 'Oslo'),
            text('c2', 'Bergen'),
            text('c3', 'A city far too long to stand beside another'),
          ],
        },
      ],
    ],
    asks: [
      { id: 'k1', do: 'click', blocks: ['b1', 'b2'], pick: 'one' },
      { id: 'k2', do: 'click', blocks: ['c1', 'c2', 'c3'], pick: 'many' },
    ],
  };
}

describe('Several groups of choices', () => {
  afterEach(() => close());

  const named = () =>
    [...page.querySelectorAll('[role="group"][aria-label]')].filter((group) =>
      group.closest('app-design-view'),
    );
  const send = () => page.querySelector<HTMLButtonElement>('button.big')!;
  const pressed = () => answers().map((answer) => answer.getAttribute('aria-pressed'));

  it('names each group, and begins its letters at A', async () => {
    await taking('player', { question: question(groups()) });

    expect(named().map((group) => group.getAttribute('aria-label'))).toEqual([
      'Which country?',
      'Choice 2',
    ]);
    expect(named().map((group) => [...group.querySelectorAll('.d-press')].map(words))).toEqual([
      ['A Norway', 'B Sweden'],
      ['A Oslo', 'B Bergen', 'C A city far too long to stand beside another'],
    ]);
    // Two by two only where all in the group are short.
    expect(named().map((group) => group.className.includes('d-cols-2'))).toEqual([true, false]);
  });

  it('leaves the other groups at a press, and asks before one is left out', async () => {
    await taking('player', { question: question(groups()) });
    await press(2);
    await press(3);
    expect(pressed()).toEqual(['false', 'false', 'true', 'true', 'false']);

    skipped += GLANCE;
    send().click();
    await render();
    expect(words(send())).toBe('Send with 1 missing?');

    await press(1);
    expect(pressed()).toEqual(['false', 'true', 'true', 'true', 'false']);
    skipped += GLANCE;
    send().click();
    await render();
    const sent = request('POST', ANSWERS);
    expect(sent.request.body).toMatchObject({ answer: { k1: ['b2'], k2: ['c1', 'c2'] } });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    // What was not sent yet is also kept on the server.
    http.match((r) => r.method === 'PUT').forEach((draft) => draft.flush(null));
    await render();
  });

  it('leaves one group as it was: no name, and no two by two', async () => {
    await taking('player');
    expect(named()).toEqual([]);
    expect(page.querySelector('.d-groups, .d-cols-2')).toBeNull();
  });
});

describe('A design on the big screen', () => {
  afterEach(() => close());

  it('shows the answers to nobody to press, and counts them once closed', async () => {
    await taking('host', { players: [], answers: { received: 0, expected: 3 } });
    expect(answers()).toHaveLength(0);
    expect(cards().map(words)).toEqual(['A Oslo', 'B Bergen', 'C Riga']);
    expect(page.querySelector('app-media-image img')).not.toBeNull();

    await state({
      role: 'host',
      state: 'QUESTION_CLOSED',
      players: [],
      solution: { k1: ['b1'] },
      answers: { received: 3, expected: 3, counts: { k1: { b1: 2, b2: 1, b3: 0 } } },
    });

    expect(words(cards()[0])).toBe(`A Oslo ${en.result.correctOne} 2 ${en.host.answersWord}`);
    expect(words(cards()[1])).toBe(`B Bergen 1 ${en.host.answerWord}`);
    expect(words(cards()[2])).toBe(`C Riga 0 ${en.host.answersWord}`);
  });
});

describe('The view of a design', () => {
  async function view(shown: Design, ghosts: boolean) {
    TestBed.configureTestingModule({ providers: [provideTranslations()] });
    const fixture = TestBed.createComponent(DesignView);
    fixture.componentRef.setInput('design', shown);
    fixture.componentRef.setInput('screen', 'phone');
    fixture.componentRef.setInput('ghosts', ghosts);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const unfinished = (): Design => ({
    rows: [
      [
        { id: 'a1', blocks: [text('q', ''), { id: 'm', block: 'media' }] },
        { id: 'a2', blocks: [] },
      ],
    ],
    asks: [],
  });

  it('shows empty blocks and areas only when asked to', async () => {
    expect((await view(unfinished(), true)).querySelectorAll('.d-ghost')).toHaveLength(3);
    TestBed.resetTestingModule();
    expect((await view(unfinished(), false)).querySelectorAll('.d-words')).toHaveLength(0);
  });

  it('letters up to twelve answers, and says so when it lacks a block', async () => {
    const ids = Array.from({ length: 11 }, (_, index) => `b${index}`);
    const shown = await view(
      {
        rows: [
          [
            { id: 'a1', blocks: ids.map((id) => text(id, id)) },
            { id: 'a2', blocks: [{ id: 'x', block: 'later', text: 'x' }] },
          ],
        ],
        asks: [{ id: 'k1', do: 'click', blocks: [...ids, 'x'], pick: 'one' }],
      },
      false,
    );

    const marks = [...shown.querySelectorAll('app-answer-mark')];
    expect(marks.at(-1)!.textContent!.trim()).toBe('L');
    expect(shown.textContent).toContain(en.game.partMissing);
  });
});
