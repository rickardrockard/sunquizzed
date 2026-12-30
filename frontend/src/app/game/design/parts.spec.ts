import { vi } from 'vitest';
import { http, open, page, render, request, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { square, topology, useFakeCanvas } from '../../testing/map';
import { plain, suggest } from '../../map/suggest';
import { GameState } from '../game-state';
import { GLANCE, SETTLE } from '../settle';
import { Design } from './design';
import { numberOf } from './values';

const PIN = '482913';
const ANSWERS = `/api/games/${PIN}/answers`;
const DRAFT = `/api/games/${PIN}/draft`;

const COUNTRIES = topology(
  square('MM', 'Myanmar', -40, -20, 30),
  square('BF', 'Burkina Faso', 0, -20, 30),
  square('AX', 'Åland', 40, -20, 30),
);
const PLACES = [
  ['Springfield', 'Springfield', 'MM', -30, 0, 100, 0, 'p1'],
  ['Springfield', 'Springfield', 'BF', 10, 0, 90, 0, 'p2'],
  ['Naypyidaw', 'Naypyidaw', 'MM', -20, 0, 80, 1, 'p3'],
];

const view = { west: -60, south: -40, east: 90, north: 40 };

const naming: Design = {
  rows: [
    [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Name them' }] }],
    [
      {
        id: 'a2',
        blocks: [
          {
            id: 'm',
            block: 'map',
            view,
            layers: ['borders'],
            marks: [{ area: 'MM' }, { area: 'BF' }],
          },
        ],
      },
    ],
  ],
  asks: [{ id: 'k1', do: 'name', blocks: ['m'] }],
};

const typing: Design = {
  rows: [
    [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Two things' }] }],
    [
      { id: 'a2', blocks: [{ id: 'f1', block: 'field', number: true, unit: 'metres' }] },
      { id: 'a3', blocks: [{ id: 'f2', block: 'field', list: 'countries' }] },
    ],
  ],
  asks: [
    { id: 'k1', do: 'type', blocks: ['f1'] },
    { id: 'k2', do: 'type', blocks: ['f2'] },
  ],
};

let revision = 0;
let skipped = 0;

async function state(design: Design, next: Partial<GameState> = {}): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: { design, timing: 'none', maxPoints: 1 },
    playing: true,
    playerCount: 2,
    me: { nickname: 'Åsa', points: 0, rank: 1 },
    ...next,
  });
  skipped += GLANCE;
}

async function playing(design: Design, next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(`sunquizzed.token.player.${PIN}`, 'secret');
  await open(`/play/${PIN}`);
  await accept();
  await state(design, next);
}

/** Answers each request for the map's files as it comes, until `check` passes. */
async function serve(check: () => void): Promise<void> {
  const files: Record<string, unknown> = {
    'countries.json': COUNTRIES,
    'places.json': PLACES,
    'facts.json': { MM: { also: ['Burma'], capitalAlso: ['Rangoon'] } },
  };
  await until(() => {
    for (const sent of http.match((r) => r.url === '/api/info' || r.url.startsWith('/api/map/'))) {
      if (!sent.cancelled) {
        sent.flush(
          (sent.request.url === '/api/info'
            ? { message: 'x', mapVersion: 'v1' }
            : files[sent.request.url.split('/').at(-1)!]) as object,
        );
      }
    }
    check();
  });
}

const words = () => page.textContent!.replace(/\s+/g, ' ');
const sendButton = () => page.querySelector<HTMLButtonElement>('.bar .button.big')!;
const button = (name: string) =>
  [...page.querySelectorAll('button')].find((each) => each.textContent!.trim() === name)!;
const inputs = () => [...page.querySelectorAll<HTMLInputElement>('app-design-view input')];
const suggestions = () =>
  [...page.querySelectorAll('.d-suggestion')].map((each) =>
    [...each.children].map((part) => part.textContent!.trim()).join(' '),
  );

async function write(input: HTMLInputElement, text: string): Promise<void> {
  input.focus();
  input.value = text;
  input.dispatchEvent(new Event('input'));
  await render();
}

async function enter(input: HTMLInputElement): Promise<void> {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await render();
}

/** The drafts sent so far, answered. */
function drafts(): unknown[] {
  return http
    .match((r) => r.method === 'PUT' && r.url === DRAFT)
    .map((sent) => {
      sent.flush(null, { status: 204, statusText: 'No Content' });
      return sent.request.body.answer;
    });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useFakeSockets();
  useFakeCanvas();
  revision = 0;
  skipped = 0;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + skipped);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('suggestions while typing', () => {
  const list = [
    { id: 'MM', name: 'Myanmar', also: ['Burma'] },
    { id: 'BF', name: 'Burkina Faso' },
    { id: 'BI', name: 'Burundi' },
    { id: 'AX', name: 'Åland' },
    { id: 'CI', name: 'Côte d’Ivoire' },
  ];
  const names = (typed: string) => suggest(list, typed, 'sv').map(({ name }) => name);

  it('finds by another name, by a later word, and without accents', () => {
    expect(names('burma')).toEqual(['Myanmar']);
    expect(names('bur')).toEqual(['Burkina Faso', 'Burundi', 'Myanmar']);
    expect(names('å')).toEqual(['Åland']);
    expect(names('faso')).toEqual(['Burkina Faso']);
    expect(names('cote divoire')).toEqual(['Côte d’Ivoire']);
    expect(plain('Sankt-Pölten ø')).toBe('sankt polten o');
  });

  it('waits for two letters in a long list, and shows at most four', () => {
    const long = Array.from({ length: 60 }, (_, i) => ({ id: `${i}`, name: `Alfa ${i}` }));
    expect(suggest(long, 'a', 'sv')).toEqual([]);
    expect(suggest(long, 'al', 'sv')).toHaveLength(4);
  });

  it('reaches each of five places called Victoria', () => {
    const countries = ['Argentina', 'Kanada', 'Malta', 'Mexiko', 'Seychellerna'];
    const places = countries.map((where) => ({
      id: where,
      name: 'Victoria',
      where,
      capital: where === 'Seychellerna',
    }));
    const found = (typed: string) => suggest(places, typed, 'sv').map(({ id }) => id);
    expect(found('victoria')).toEqual(['Seychellerna', 'Argentina', 'Kanada', 'Malta']);
    expect(found('victoria mex')).toEqual(['Mexiko']);
    expect(found('Victoria, Kanada')).toEqual(['Kanada']);
  });

  it('reads a number with a comma or spaces', () => {
    expect(numberOf('2 097,5')).toBe(2097.5);
    expect(numberOf('2,1,1')).toBeNull();
  });
});

describe('naming what is marked', () => {
  it('names with the keyboard alone, and asks before sending with some missing', async () => {
    await playing(naming);
    await serve(() => expect(button('Next')).toBeTruthy());
    expect(sendButton().textContent).toContain('Done, 0 of 2');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');

    button('Next').click();
    await serve(() => expect(inputs()).toHaveLength(1));
    const field = inputs()[0];
    expect(document.activeElement).toBe(field);
    await write(field, 'burma');
    // Another name of a country finds it.
    expect(suggestions()).toEqual(['Myanmar Burma']);
    await write(field, 'faso');
    await enter(field);

    expect(inputs()).toHaveLength(0);
    expect(document.activeElement).toBe(button('Next'));
    expect(sendButton().textContent).toContain('Done, 1 of 2');
    await until(() => expect(drafts()).toEqual([{ k1: { BF: 'BF' } }]));

    sendButton().click();
    await render();
    expect(sendButton().textContent).toContain('Send with 1 missing?');
    // A double press is not a yes.
    sendButton().click();
    http.expectNone(ANSWERS);
    skipped += SETTLE;
    sendButton().click();
    expect(request('POST', ANSWERS).request.body.answer).toEqual({ k1: { BF: 'BF' } });
  });

  it('keeps what was filled in through a reload, as the server has it', async () => {
    await playing(naming, { draft: { k1: { BF: 'MM' } } });
    await serve(() => expect(sendButton().textContent).toContain('Done, 1 of 2'));
  });

  it('shows what was wrong and missed once time has run out', async () => {
    await playing(naming, {
      state: 'QUESTION_CLOSED',
      answer: { k1: { BF: 'AX' } },
      solution: { k1: ['MM', 'BF'] },
      result: { share: 0, points: 0, right: 0, wrong: 1, missed: 1 },
    });
    await serve(() => expect(words()).toContain('Wrong: ✗ Burkina Faso (you wrote Åland)'));
    await serve(() => expect(words()).toContain('Missed: – Myanmar'));
    expect(words()).toContain('0 right, 1 wrong, 1 missed');
  });

  it('shows on the big screen which the fewest knew', async () => {
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'secret');
    await open(`/host/${PIN}`);
    await accept();
    await state(naming, {
      role: 'host',
      state: 'QUESTION_CLOSED',
      solution: { k1: ['MM', 'BF'] },
      answers: { received: 4, expected: 4, counts: { k1: { MM: 3, BF: 1 } } },
    });
    await serve(() =>
      expect(words()).toMatch(/Hardest \(right of 4\): ?Burkina Faso 1 ?Myanmar 3/),
    );
  });
});

describe('typing', () => {
  it('tells two places of the same name apart', async () => {
    const places: Design = {
      rows: [[{ id: 'a', blocks: [{ id: 'f', block: 'field', list: 'places' }] }]],
      asks: [{ id: 'k', do: 'type', blocks: ['f'] }],
    };
    await playing(places);
    await serve(() => expect(inputs()).toHaveLength(1));
    // Another spelling of a capital finds it.
    await write(inputs()[0], 'rang');
    expect(suggestions()).toEqual(['Naypyidaw Myanmar']);
    await write(inputs()[0], 'spring');
    expect(suggestions()).toEqual(['Springfield Burkina Faso', 'Springfield Myanmar']);
    page.querySelectorAll<HTMLButtonElement>('.d-suggestion')[1].click();
    await render();
    // Which of the two was chosen stays to be seen.
    expect(inputs()[0].value).toBe('Springfield, Myanmar');
    sendButton().click();
    expect(request('POST', ANSWERS).request.body.answer).toEqual({ k: 'p1' });
  });

  it('takes a number and one of a list, and sends both', async () => {
    await playing(typing);
    await serve(() => expect(inputs()).toHaveLength(2));
    const [number, list] = inputs();
    expect(words()).toContain('metres');
    await write(number, '2 097,5');
    // A list of at most 50 says something after one letter.
    await write(list, 'å');
    await enter(list);
    expect(list.value).toBe('Åland');
    expect(sendButton().textContent).toContain('Done, 2 of 2');
    sendButton().click();
    expect(request('POST', ANSWERS).request.body.answer).toEqual({ k1: 2097.5, k2: 'AX' });
  });

  it('does not call a plain answer wrong before the host has judged it', async () => {
    const plainly: Design = {
      rows: [[{ id: 'a', blocks: [{ id: 'f', block: 'field' }] }]],
      asks: [{ id: 'k', do: 'type', blocks: ['f'] }],
    };
    await playing(plainly, {
      state: 'QUESTION_CLOSED',
      answer: { k: 'Oslo stad' },
      solution: { k: { texts: ['Oslo'] } },
    });
    await serve(() => expect(words()).toContain('Oslo stad'));
    expect(words()).not.toContain('Right answer: Oslo');
  });

  it('shows what was right, and on the big screen the nearest numbers', async () => {
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'secret');
    await open(`/host/${PIN}`);
    await accept();
    await state(typing, {
      role: 'host',
      state: 'QUESTION_CLOSED',
      solution: { k1: { value: 2000, full: 0, none: 1000 }, k2: { items: ['BF'] } },
      answers: {
        received: 2,
        expected: 2,
        given: {
          k1: [
            { answer: 900, nickname: 'Moa', share: 0 },
            { answer: 1900, nickname: 'Nils', share: 0.9 },
          ],
          k2: [],
        },
      },
    });
    await serve(() => expect(words()).toContain('Burkina Faso'));
    expect(words()).toContain('2,000 metres');
    expect(words()).toMatch(/Nearest: Nils 1,900 metres ?Moa 900 metres/);
  });
});
