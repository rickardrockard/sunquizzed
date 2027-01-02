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
