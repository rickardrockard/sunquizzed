import { vi } from 'vitest';
import { http, open, page, render, request, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { square, topology, useFakeCanvas } from '../../testing/map';
import en from '../../../../public/i18n/en.json';
import { MapData } from '../../map/map-data';
import { plain, suggest, typedInFull } from '../../map/suggest';
import { GameState } from '../game-state';
import { GLANCE, SETTLE } from '../settle';
import { Design, DesignBlock } from './design';
import design from './texts.en.json';
import { apart, groupsOf } from './parts';
import { TestBed } from '@angular/core/testing';
import { provideTranslations } from '../../i18n/provide-translations';
import { FETCH_DRAFTS } from '../../play/answer-sender';
import { DesignNamer } from './namer';
import { nextMark } from './naming';
import { ACTS } from './registry';
import { couldBeMisread, numberOf } from './values';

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
  // Smaller than p1, and alike to look at.
  ['Springfield', 'Springfield', 'MM', -35, 5, 10, 0, 'p4'],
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
    expect(numberOf('2 097,5', 'sv')).toBe(2097.5);
    expect(numberOf('8,849', 'sv')).toBe(8.849);
    expect(numberOf('2,1,1', 'sv')).toBeNull();
    expect(numberOf('2,5', 'en')).toBe(2.5);
    expect(numberOf('0,849', 'en')).toBe(0.849);
    expect(numberOf('8,849', 'en')).toBe(8849);
    expect(numberOf('-1,234,567.5', 'en')).toBe(-1234567.5);
    expect(numberOf('1,23,456', 'en')).toBeNull();
    expect(['8,849', '8.849'].every(couldBeMisread)).toBe(true);
    expect(['8849', '2,5', '0,849'].some(couldBeMisread)).toBe(false);
  });
});

describe('a choice of several among several asks', () => {
  it('leaves the ask out when nothing is ticked any more', () => {
    const ask = { id: 'k', do: 'click' as const, blocks: ['a', 'b'], pick: 'many' as const };
    const one = ACTS['click'](ask, { other: ['x'] }, 'a');
    expect(one).toEqual({ other: ['x'], k: ['a'] });
    expect(ACTS['click'](ask, one, 'a')).toEqual({ other: ['x'] });
  });
});

describe('what is filled in and not sent', () => {
  it('is sent again after a reload', async () => {
    sessionStorage.setItem(
      `sunquizzed.draft.${PIN}`,
      JSON.stringify({ token: 'secret', question: 1, answer: { k1: { MM: 'MM' } }, server: true }),
    );
    await playing(naming);
    await serve(() => expect(drafts()).toEqual([{ k1: { MM: 'MM' } }]));
  });

  it('is still sent when the code for it did not come the first time', async () => {
    let fetches = 0;
    const fetch = () =>
      fetches++ ? import('./drafts') : Promise.reject(new Error('the network is away'));
    TestBed.overrideProvider(FETCH_DRAFTS, { useValue: fetch });
    sessionStorage.setItem(
      `sunquizzed.draft.${PIN}`,
      JSON.stringify({ token: 'secret', question: 1, answer: { k1: { MM: 'MM' } }, server: true }),
    );
    await playing(naming);
    let sent: unknown[] = [];
    await vi.waitFor(
      async () => {
        await render();
        sent = [...sent, ...drafts()];
        expect(sent).toEqual([{ k1: { MM: 'MM' } }]);
      },
      { timeout: 4000 },
    );
  });
});

describe('naming what is marked', () => {
  it('names with the keyboard alone, and asks before sending with some missing', async () => {
    await playing(naming);
    await serve(() => expect(button('Next')).toBeTruthy());
    expect(sendButton().textContent).toContain('Answer first (0 of 2)');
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
    expect(sendButton().textContent).toContain('Send answer (1 of 2)');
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

  it('takes a name typed in full, also with the way back to the map', async () => {
    await playing(naming);
    await serve(() => expect(button('Next')).toBeTruthy());
    button('Next').click();
    await serve(() => expect(inputs()).toHaveLength(1));
    // The mark in the middle comes first.
    await write(inputs()[0], 'myanmar');
    button(design.parts.back).click();
    await render();

    expect(sendButton().textContent).toContain('Send answer (1 of 2)');
    await until(() => expect(drafts()).toEqual([{ k1: { BF: 'MM' } }]));
  });

  it('keeps what was filled in through a reload, as the server has it', async () => {
    await playing(naming, { draft: { k1: { BF: 'MM' } } });
    await serve(() => expect(sendButton().textContent).toContain('Send answer (1 of 2)'));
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

  it('lists what was wrong and missed in the order of the alphabet', async () => {
    // By id as the answer has them, which is not by name.
    const marks = [{ area: 'AX' }, { area: 'BF' }, { area: 'MM' }];
    const design: Design = {
      ...naming,
      rows: [naming.rows[0], [{ id: 'a2', blocks: [{ ...naming.rows[1][0].blocks[0], marks }] }]],
    };
    const closed = (answer: Record<string, string>) => ({
      state: 'QUESTION_CLOSED' as const,
      solution: { k1: ['AX', 'BF', 'MM'] },
      answer: { k1: answer },
      result: { share: 0, points: 0, right: 0, wrong: 0, missed: 3 },
    });
    await playing(design, closed({}));
    await serve(() => expect(words()).toMatch(/Missed: – Åland.*Burkina Faso.*Myanmar/));
    await state(design, closed({ AX: 'MM', MM: 'BF', BF: 'AX' }));
    await serve(() => expect(words()).toMatch(/Wrong: ✗ Åland.*✗ Burkina Faso.*✗ Myanmar \(/));
  });

  it('does not keep letters typed for one mark when another is chosen', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslations()] });
    const namer = TestBed.createComponent(DesignNamer);
    namer.componentRef.setInput('askId', 'k');
    namer.componentRef.setInput('marks', [{ area: 'MM' }, { area: 'BF' }]);
    namer.componentRef.setInput('screen', 'phone');
    namer.componentRef.setInput('nameOf', (id: string) => id);
    namer.componentRef.setInput('items', [{ id: 'MM', name: 'Myanmar' }]);
    namer.componentRef.setInput('chosen', 'MM');
    await namer.whenStable();
    const input = () => (namer.nativeElement as HTMLElement).querySelector('input')!;
    input().value = 'mya';
    input().dispatchEvent(new Event('input'));
    await namer.whenStable();
    namer.componentRef.setInput('chosen', 'BF');
    await namer.whenStable();
    expect(input().value).toBe('');
  });

  it('goes back to the only mark left when its name was just cleared', () => {
    const marks = [{ area: 'MM' }, { area: 'BF' }];
    const here = () => ({ lat: 0, lon: 0 });
    expect(nextMark(marks, { MM: 'MM' }, 'BF', here, here())).toBe('BF');
    expect(nextMark(marks, { MM: 'MM', BF: 'BF' }, 'BF', here, here())).toBeNull();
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
  const height: Design = {
    rows: [[{ id: 'a', blocks: [{ id: 'f', block: 'field', number: true }] }]],
    asks: [{ id: 'k', do: 'type', blocks: ['f'] }],
  };

  it('reads an English thousands separator, says so, and writes none back', async () => {
    await playing(height);
    await serve(() => expect(inputs()).toHaveLength(1));
    await write(inputs()[0], '8,849');
    expect(words()).toContain('Read as 8849');
    await write(inputs()[0], '8849');
    expect(words()).not.toContain('Read as');
    await write(inputs()[0], '1,234,567');
    sendButton().click();
    expect(request('POST', ANSWERS).request.body.answer).toEqual({ k: 1234567 });
  });

  it('writes a number that the server has back without separators', async () => {
    await playing(height, { draft: { k: 1234567 } });
    await serve(() => expect(inputs()[0].value).toBe('1234567'));
  });

  it('lists one of the places that look alike: the marked one, or else the largest', async () => {
    await playing(naming);
    const data = TestBed.inject(MapData);
    const ids = async (marked: string[]) => {
      let found: string[] | undefined;
      void data.items(['places'], marked).then((items) => (found = items.map(({ id }) => id)));
      await serve(() => expect(found).toBeDefined());
      return found!.sort();
    };
    expect(await ids([])).toEqual(['p1', 'p2', 'p3']);
    expect(await ids(['p4'])).toEqual(['p2', 'p3', 'p4']);
  });

  const oneOf = (list: string | string[]): Design => ({
    rows: [[{ id: 'a', blocks: [{ id: 'f', block: 'field', list }] }]],
    asks: [{ id: 'k', do: 'type', blocks: ['f'] }],
  });
  const choose = design.parts.chooseFirst;

  it('takes a name of the list that is typed in full, whatever the case', async () => {
    await playing(oneOf('countries'));
    await serve(() => expect(inputs()).toHaveLength(1));
    expect(sendButton().textContent!.trim()).toBe(choose);

    // Part of a name is no answer, and it says what is to be done.
    await write(inputs()[0], 'burkina');
    expect(suggestions()).toEqual(['Burkina Faso']);
    expect(page.querySelector('.d-suggestions p')!.textContent).toBe(choose);
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');

    await write(inputs()[0], 'BURKINA faso');
    expect(sendButton().textContent!.trim()).toBe(en.answer.send);
    expect(sendButton().getAttribute('aria-disabled')).toBe('false');
    expect(page.querySelector('.d-suggestions p')).toBeNull();
    // Not rewritten under the hand that types.
    expect(inputs()[0].value).toBe('BURKINA faso');
    // Kept on the server as if chosen, so that it counts when time runs out.
    await until(() => expect(drafts()).toEqual([{ k: 'BF' }]));

    inputs()[0].blur();
    await render();
    expect(inputs()[0].value).toBe('Burkina Faso');
    expect(suggestions()).toEqual([]);

    // Written over, it is no answer again.
    await write(inputs()[0], 'Burkina Fas');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    expect(inputs()[0].value).toBe('Burkina Fas');
  });

  it('goes on from a name to a longer one that begins with it', async () => {
    await playing(oneOf(['Niger', 'Nigeria']));
    await write(inputs()[0], 'Niger');
    expect(sendButton().getAttribute('aria-disabled')).toBe('false');
    expect(suggestions()).toEqual(['Niger', 'Nigeria']);
    await write(inputs()[0], 'Nigeri');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    await write(inputs()[0], 'nigeria');
    await enter(inputs()[0]);
    expect(inputs()[0].value).toBe('Nigeria');
    sendButton().click();
    expect(request('POST', ANSWERS).request.body.answer).toEqual({ k: 'Nigeria' });
  });

  it('chooses on Enter what is typed in full, before one that only sorts first', () => {
    const list = [
      { id: 'a', name: 'Oslo' },
      { id: 'b', name: 'Springfield', where: 'Burkina Faso' },
      { id: 'c', name: 'Springfield', where: 'Myanmar', also: ['Oslo'] },
    ];
    // Another name that finds an entry is not its name.
    expect(typedInFull(list, ' oslo ')).toBe('a');
    expect(typedInFull(list, 'Springfield')).toBeUndefined();
    expect(typedInFull(list, 'springfield, myanmar')).toBe('c');
    expect(typedInFull(list, 'Spring')).toBeUndefined();
    expect(typedInFull(list, '')).toBeUndefined();
  });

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
    expect(sendButton().textContent).toContain('Send answer (2 of 2)');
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

describe('The hardest to name, on the big screen', () => {
  it('lists those that equally many knew by name, not by code', async () => {
    TestBed.configureTestingModule({ providers: [provideTranslations()] });
    const fixture = TestBed.createComponent(DesignNamer);
    const names: Record<string, string> = { AD: 'Andorra', AL: 'Albania', BF: 'Burkina Faso' };
    const set = (name: string, value: unknown) => fixture.componentRef.setInput(name, value);
    set('askId', 'k1');
    set('screen', 'stage');
    set('marks', [{ area: 'AD' }, { area: 'AL' }, { area: 'BF' }]);
    set('named', {});
    set('items', null);
    set('closed', true);
    set('counts', { AD: 1, AL: 1, BF: 0 });
    set('total', 2);
    set('nameOf', (id: string) => names[id]);
    await fixture.whenStable();
    const listed = (fixture.nativeElement as HTMLElement).querySelectorAll('.d-one');
    expect([...listed].map((one) => one.textContent!.trim())).toEqual([
      'Burkina Faso 0',
      'Albania 1',
      'Andorra 1',
    ]);
  });
});

describe('Groups of choices', () => {
  const text = (id: string, words: string, step?: number): DesignBlock => ({
    id,
    block: 'text',
    text: words,
    step,
  });
  const click = (id: string, ...blocks: string[]) => ({ id, do: 'click', blocks });
  const of = (blocks: DesignBlock[], ...asks: Design['asks']) =>
    [...groupsOf({ rows: [[{ id: 'a', blocks }]], asks }).values()].map((group) => group.name);

  it('is called what the last text before it says', () => {
    const blocks = [
      text('t', 'Asked'),
      text('u', ' The  country: '),
      text('b1', 'Norway'),
      text('c1', 'Oslo'),
      text('v', 'A clue', 2),
      text('d1', 'Norsk'),
    ];
    const asks = [click('k1', 'b1'), click('k2', 'c1'), click('k3', 'd1')];

    // Not one with another group in between, nor a clue.
    expect(of(blocks, ...asks)).toEqual(['The country', null, null]);
    // One group has no name.
    expect(of(blocks, asks[0])).toEqual([]);
  });

  it('stands in an area of its own, with the text before it', () => {
    const blocks = [text('t', 'One'), text('b1', 'A'), text('u', 'Two'), text('c1', 'B')];
    const asks = [click('k1', 'b1'), click('k2', 'c1')];

    const rows = apart([[{ id: 'a', blocks }]], asks);

    expect(rows.map((row) => row.map((area) => area.blocks.map(({ id }) => id)))).toEqual([
      [['t', 'b1']],
      [['u', 'c1']],
    ]);
  });
});
