import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import en from '../../../public/i18n/en.json';
import { DesignView } from '../game/design/design-view';
import {
  answer,
  button,
  close,
  filled,
  fixture,
  http,
  open,
  page,
  press,
  render,
  request,
  signedIn,
  until,
} from '../testing/harness';
import { choices } from '../testing/questions';
import texts from './texts.en.json';

const { editor, studio } = texts;

const question = (id: string, asked: string) => ({
  id,
  design: {
    ...choices(asked, ['Yes', 'No']),
    asks: [{ ...choices(asked, ['Yes', 'No']).asks[0], right: ['a'] }],
  },
  timeLimitSeconds: 20,
  readingTimeSeconds: 3,
  maxPoints: 1000,
});

/** As the server answers: a page has no time and no points. */
const info = (id: string, words: string) => ({
  id,
  design: {
    rows: [[{ id: `${id}-a`, blocks: [{ id: `${id}-b`, block: 'text', text: words }] }]],
    asks: [],
  },
});

const first = question('a', 'Is it north?');
const second = question('b', 'Is it south?');
const part = info('p', 'Part 2: Capitals');

const quiz = (version: number, ...questions: object[]) => ({
  id: 'q1',
  title: 'Capitals',
  version,
  updatedAt: '2027-01-02T10:00:00Z',
  timing: 'speed',
  playback: 'host',
  questions,
});

const QUIZ = '/api/quizzes/q1';
const QUESTIONS = `${QUIZ}/questions`;
const ORDER = `${QUIZ}/question-order`;

async function start(...questions: object[]) {
  await open('/quizzes/q1');
  await answer('GET', QUIZ, quiz(7, ...questions));
}

async function studioAt(id: string, ...questions: object[]) {
  await open(`/quizzes/q1/studio/${id}`);
  await until(() => request('GET', QUIZ).flush(quiz(7, ...questions)));
  await answer('GET', '/api/question-types', { questionTypes: [] });
}

const named = (text: string, number: number) => filled(text, { number });
const words = (element: Element | null) => element!.textContent!.replace(/\s+/g, ' ').trim();
const cards = () => [...page.querySelectorAll('.questions > li')];
const headings = () => cards().map((card) => words(card.querySelector('h2')));
const status = () => words(page.querySelector('[role=status]'));
const todo = () => words(page.querySelector('.status-line .todo'));
const card = async (name: string) => {
  [...page.querySelectorAll<HTMLButtonElement>('app-studio-starts .card-button')]
    .find((each) => each.querySelector('.name')!.textContent!.trim() === name)!
    .click();
  await render();
};
const screens = () =>
  fixture.debugElement
    .queryAll(By.directive(DesignView))
    .map((view) => (view.componentInstance as DesignView).screen());
async function write(at: number, value: string) {
  const field = page.querySelectorAll('textarea')[at];
  field.value = value;
  field.dispatchEvent(new Event('input'));
  await render();
}

afterEach(close);

describe('Info pages on a quiz’s page', () => {
  it('are told from questions, which are numbered without them', async () => {
    await start(first, part, second);

    expect(page.textContent).toContain(filled(en.quizzes.questionCount, { count: 2 }));
    expect(headings()).toEqual(['Is it north?', 'Part 2: Capitals', 'Is it south?']);
    expect(words(cards()[1])).toContain(editor.page);
    expect(words(cards()[1])).not.toContain('Question');
    expect(words(cards()[2])).toContain(named(editor.question, 2));
    // Nothing of time or points is said of a page.
    expect(words(cards()[1])).not.toContain('seconds');
    expect(button(named(editor.moveUpNamed, 2))).toBeTruthy();
    expect(button(editor.pageMoveUpNamed)).toBeTruthy();
  });

  it('that are first or last say so as pages, beside what moves them', async () => {
    const end = info('z', 'The end');
    await start(part, first, end);

    const said = (name: string) =>
      label(name)
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => words(page.querySelector(`#${id}`)));
    expect(said(editor.pageMoveUpNamed)).toContain(editor.pageIsFirst);
    expect(words(cards()[2])).toContain(editor.pageIsLast);
    expect(words(cards()[2])).not.toContain(editor.isLast);
    expect(words(cards()[0])).not.toContain(editor.isFirst);
  });

  it('say by what they stand after a move, as does a question that passes one', async () => {
    await start(first, part, second);

    await press(editor.pageMoveUpNamed);
    const moved = request('PUT', `${ORDER}?version=7`);
    expect(moved.request.body).toEqual({ questionIds: ['p', 'a', 'b'] });
    moved.flush(quiz(8, part, first, second));
    await render();
    expect(status()).toBe(named(editor.pageMovedBefore, 1));

    await press(named(editor.moveUpNamed, 1));
    await answer('PUT', `${ORDER}?version=8`, quiz(9, first, part, second));
    expect(status()).toBe(named(editor.movedBeforePage, 1));
  });

  it('are deleted as a question, and asked about as pages', async () => {
    await start(first, part, second);

    await press(editor.pageDeleteNamed);
    expect(page.textContent).toContain(editor.pageDelete);
    await press(named(editor.moveDownNamed, 1));
    expect(status()).toBe(editor.pageAnswerFirst);
    http.expectNone(`${ORDER}?version=7`);
    await press(editor.pageConfirmDelete);
    await answer('DELETE', `${QUESTIONS}/p?version=7`, quiz(8, first, second));

    expect(status()).toBe(editor.pageDeleted);
    // On to what took its place.
    expect(words(document.activeElement)).toBe('Is it south?');
  });

  it('do not make a quiz playable by themselves', async () => {
    await start(part);

    expect(page.textContent).toContain(editor.startNeedsQuestion);
    expect(page.textContent).not.toContain(en.quiz.noQuestions);
    expect(button(editor.start).getAttribute('aria-disabled')).toBe('true');
    await press(editor.start);
    http.expectNone('/api/games');
  });

  it('count towards what a quiz holds, which is said', async () => {
    await start(first, ...Array.from({ length: 99 }, (_, i) => info(`p${i}`, `Page ${i}`)));

    expect(page.querySelector('#cannot-add')!.textContent).toContain(
      filled(editor.full, { max: 100 }),
    );
  });
});

describe('An info page in the studio', () => {
  it('is begun as a new section, asks nothing, and needs something to show', async () => {
    await studioAt('new', first);
    await card(studio.page.section);

    expect(words(page.querySelector('h1'))).toBe(studio.page.new);
    // Nothing to answer with, and nothing about time, points or types.
    expect(page.querySelector('details')).toBeNull();
    expect(page.querySelector('.share')).toBeNull();
    expect(page.querySelector('app-studio-clues')).toBeNull();
    expect(page.querySelector('.rightb')).toBeNull();
    expect(page.querySelector('.switch input')).toBeNull();
    expect(page.textContent).not.toContain(studio.group.add);
    page.querySelector<HTMLButtonElement>('app-block-menu .add')!.click();
    await render();
    const offered = [...page.querySelectorAll('[role=menuitem] strong')].map(words);
    expect(offered).toContain(studio.addMap);
    expect(offered).not.toContain(studio.addField);
    expect(offered).not.toContain(studio.addScale);

    expect(todo()).toContain(studio.todo.page);
    await press(studio.page.save);
    http.expectNone(`${QUESTIONS}?version=7`);

    await write(0, 'Part 2: Capitals');
    expect(todo()).toContain(studio.page.ready);
    await press(studio.page.save);
    const sent = request('POST', `${QUESTIONS}?version=7`);
    // The empty picture is left out, and with it its area.
    expect(Object.keys(sent.request.body)).toEqual(['id', 'design']);
    expect(sent.request.body.design.asks).toEqual([]);
    expect(sent.request.body.design.rows).toHaveLength(1);
    expect(sent.request.body.design.rows[0][0].blocks).toEqual([
      { id: expect.any(String), block: 'text', text: 'Part 2: Capitals' },
    ]);
  });

  it('begun as instructions holds how it works and an empty text', async () => {
    await studioAt('new', first);
    await card(studio.page.instructions);

    const texts = [...page.querySelectorAll('textarea')].map((field) => field.value);
    expect(texts).toEqual([studio.page.howText, '']);
  });

  it('is shown on the big screen and a phone, with a way on and nothing to answer', async () => {
    await studioAt('p', first, part);

    expect(words(page.querySelector('h1'))).toBe(studio.page.heading);
    expect(screens()).toEqual(['stage', 'phone']);
    const preview = page.querySelector('app-studio-preview')!;
    expect(words(preview.querySelector('.tv'))).toContain('Part 2: Capitals');
    expect(words(preview.querySelector('.tv'))).toContain(studio.preview.next);
    expect(words(preview.querySelector('.tv'))).not.toContain('Question');
    expect(words(preview.querySelector('.mob'))).toContain(studio.preview.hostGoesOn);
    expect(preview.querySelector('button.send')).toBeNull();
  });

  it('opens as a page when stored, and is saved with the same ids', async () => {
    await studioAt('p', first, part);
    await write(0, 'Part 3');
    await press(studio.page.save);

    const sent = request('PUT', `${QUESTIONS}/p?version=7`);
    expect(sent.request.body).toEqual({
      design: {
        rows: [[{ id: 'p-a', blocks: [{ id: 'p-b', block: 'text', text: 'Part 3' }] }]],
        asks: [],
      },
    });
    sent.flush(quiz(8, first, info('p', 'Part 3')));
    await render();
    expect(page.querySelector('dialog')!.textContent).toContain(studio.page.saved);
  });

  it('is not counted when a question is numbered', async () => {
    await studioAt('b', first, part, second);

    expect(words(page.querySelector('h1'))).toBe(named(editor.question, 2));
  });
});

const user = { username: 'ada' };
const untimed = { ...question('c', 'Take your time?'), timing: 'none' };
const label = (name: string) => page.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!;
const suggestion = () => page.querySelector('.suggestion');
async function click(name: string) {
  label(name).click();
  await render();
}

describe('The suggestion to add an info page', () => {
  beforeEach(() => {
    localStorage.clear();
    signedIn(user);
  });

  it('stands before the question where the rules change', async () => {
    await start(first, untimed);

    expect(page.querySelectorAll('.suggestion')).toHaveLength(1);
    expect(words(cards()[1].querySelector('.suggestion'))).toContain(editor.rulesChange);
  });

  it('adds the page before the question at once, and the focus goes to it', async () => {
    await start(first, untimed);

    await click(named(editor.addSuggestedNamed, 2));
    const sent = request('POST', `${QUESTIONS}?version=7&before=c`);
    const { id, design } = sent.request.body;
    expect(design.asks).toEqual([]);
    expect(design.rows[0][0].blocks.map((block: { text: string }) => block.text)).toEqual([
      editor.rules.new,
      editor.rules.none,
    ]);
    sent.flush(quiz(8, first, { id, design }, untimed));
    await render();

    expect(suggestion()).toBeNull();
    expect(status()).toBe(editor.pageAdded);
    expect(words(document.activeElement)).toBe(editor.rules.new);
  });

  it('says why a page could not be added', async () => {
    await start(first, untimed);

    await click(named(editor.addSuggestedNamed, 2));
    request('POST', `${QUESTIONS}?version=7&before=c`).flush(
      { code: 'quiz_changed' },
      { status: 409, statusText: 'Conflict' },
    );
    await render();

    expect(page.querySelector('.foot [role=alert]')!.textContent).toContain(en.errors.quiz_changed);
    expect(label(named(editor.addSuggestedNamed, 2)).getAttribute('aria-disabled')).toBe('true');
  });

  // Before c and before d the same is said; before b the rules go back, which is another thing.
  const again = { ...untimed, id: 'd' };

  it('is declined for every question where the same would be said, and no other', async () => {
    await start(first, untimed, second, again);
    expect(page.querySelectorAll('.suggestion')).toHaveLength(3);

    await click(named(editor.declineNamed, 4));

    const lines = [...page.querySelectorAll('.suggestion:not(.held)')];
    expect(lines).toHaveLength(1);
    expect(lines[0].closest('li')!.textContent).toContain('Is it south?');
    // The line above the press keeps its room, unseen and unread, so that nothing moves.
    expect(cards()[1].querySelector('.held')!.getAttribute('aria-hidden')).toBe('true');
    expect(cards()[1].querySelector('.held button')).toBeNull();
    expect(status()).toBe(filled(editor.linesGone, { count: 2 }));
    expect(words(document.activeElement)).toBe('Take your time?');
    // A page can still be added there.
    expect(label(named(editor.pageBeforeNamed, 2))).toBeTruthy();
  });

  it('stays declined, in that quiz and for that user', async () => {
    await start(first, untimed);
    await click(named(editor.declineNamed, 2));
    expect(suggestion()).toBeNull();

    close();
    signedIn(user);
    await start(first, second, again);
    expect(suggestion()).toBeNull();

    close();
    signedIn(user);
    await start(first, { ...untimed, timing: 'limit' });
    expect(suggestion()).not.toBeNull();

    close();
    signedIn({ username: 'bo' });
    await start(first, untimed);
    expect(suggestion()).not.toBeNull();
  });

  it.each(['{"c":"x"}', 'not json', 'null', '[1, null]', '"x"'])(
    'is shown although storage holds %s',
    async (stored) => {
      localStorage.setItem('sunquizzed.noPage.q1.ada', stored);
      await start(first, untimed);

      expect(suggestion()).not.toBeNull();
      await click(named(editor.declineNamed, 2));
      expect(suggestion()).toBeNull();
    },
  );

  it('is declined without storage until the page is left', async () => {
    const refuse = () => {
      throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    await start(first, untimed);

    await click(named(editor.declineNamed, 2));

    expect(suggestion()).toBeNull();
    vi.restoreAllMocks();
  });
});

describe('Adding an info page from a quiz’s page', () => {
  const starts = () => [...page.querySelectorAll('app-studio-starts .name')].map(words);

  async function inStudio() {
    await until(() => request('GET', QUIZ).flush(quiz(7, first, second)));
    await answer('GET', '/api/question-types', { questionTypes: [] });
  }

  it('before a question opens the two starts, and saves with before', async () => {
    await start(first, second);

    await click(named(editor.pageBeforeNamed, 2));
    await inStudio();

    expect(words(page.querySelector('h1'))).toBe(named(studio.page.newBefore, 2));
    expect(starts()).toEqual([studio.page.section, studio.page.instructions]);
    await card(studio.page.instructions);
    expect(words(page.querySelector('h1'))).toBe(named(studio.page.newBefore, 2));
    await press(studio.page.save);
    const sent = request('POST', `${QUESTIONS}?version=7&before=b`);
    const saved = { id: sent.request.body.id, design: sent.request.body.design };
    sent.flush(quiz(8, first, saved, second));
    await render();

    // The next one is any question or page, and goes last.
    await press(studio.page.another);
    expect(starts()).toContain(studio.empty);
  });

  it('last is offered beside the button that adds a question', async () => {
    await start(first, second);

    await click(editor.addPage);
    await inStudio();

    expect(words(page.querySelector('h1'))).toBe(studio.page.new);
    await card(studio.page.instructions);
    await press(studio.page.save);
    request('POST', `${QUESTIONS}?version=7`).flush(quiz(8, first, second));
    await render();
  });

  it('is still asked for after "Start over", also by a reload', async () => {
    const address = '/quizzes/q1/studio/new?only=page&before=b';
    await open(address);
    await inStudio();
    await card(studio.page.instructions);

    await press(studio.startOver);

    expect(starts()).toEqual([studio.page.section, studio.page.instructions]);
    expect(TestBed.inject(Location).path()).toBe(address);
  });

  it('says that the question is gone, and then saves the page last', async () => {
    await open('/quizzes/q1/studio/new?only=page&before=b');
    await inStudio();
    await card(studio.page.instructions);
    await press(studio.page.save);
    request('POST', `${QUESTIONS}?version=7&before=b`).flush(
      { code: 'question_not_found' },
      { status: 404, statusText: 'Not Found' },
    );
    await render();

    await press(en.quiz.loadLatest);
    await answer('GET', QUIZ, quiz(8, first));
    expect(page.textContent).toContain(studio.page.beforeGone);

    await press(studio.page.save);
    request('POST', `${QUESTIONS}?version=8`).flush(quiz(9, first));
    await render();
  });
});

describe('Among other pages', () => {
  it('a moved page is told by which of them it is', async () => {
    const other = info('o', 'Another');
    const third = info('r', 'A third');
    await start(part, other, third, first);

    await press(editor.pageMoveDownNamed);
    await answer('PUT', `${ORDER}?version=7`, quiz(8, other, part, third, first));
    expect(status()).toBe(filled(editor.pageMovedAmong, { place: 2, count: 3, number: 1 }));
  });

  it('a map panel does not speak of a question', async () => {
    const map = info('m', 'Where');
    map.design.rows[0][0].blocks.push({
      id: 'map',
      block: 'map',
      view: { west: -180, south: -60, east: 180, north: 85 },
      layers: [],
    } as never);
    await studioAt('m', map);
    await until(() => request('GET', '/api/info').flush({ mapVersion: 'v1' }));
    await render();

    expect(page.querySelector('app-studio-map')!.textContent).toContain(studio.map.pageMarkSay);
    expect(page.querySelector('app-studio-map')!.textContent).not.toContain(studio.map.markSay);
    // The map itself is not what is looked at.
    http.match((sent) => sent.url.startsWith('/api/map/'));
  });
});
