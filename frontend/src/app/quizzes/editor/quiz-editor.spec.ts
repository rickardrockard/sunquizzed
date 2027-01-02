import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import en from '../../../../public/i18n/en.json';
import {
  answer,
  button,
  close,
  filled,
  fixture,
  http,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  runs,
  type,
  until,
} from '../../testing/harness';
import { choices, text as words } from '../../testing/questions';
import { COUNTRIES } from '../../testing/map';
import editorTexts from '../texts.en.json';

/** A question to click an answer of, as it is stored: the first option is right. */
const stored = (id: string, asked: string, options: string[], more: object = {}) => {
  const design = choices(asked, options);
  return {
    id,
    design: { ...design, asks: [{ ...design.asks[0], right: ['a'] }] },
    timeLimitSeconds: 30,
    readingTimeSeconds: 3,
    maxPoints: 1000,
    ...more,
  };
};

const capitals = stored('a', 'Vilka är <b>huvudstäder</b>? {{title}}', ['Oslo', 'Bergen'], {
  maxPoints: 500,
});
const norway = stored('b', 'Oslo ligger i Norge', ['Sant', 'Falskt'], { timeLimitSeconds: 20 });

type Stored = typeof capitals;

const quiz = (version: number, ...questions: object[]) => ({
  id: 'q1',
  title: 'Huvudstäder',
  version,
  updatedAt: '2026-12-27T10:15:30Z',
  timing: 'speed',
  playback: 'host',
  questions,
});

const QUIZ = '/api/quizzes/q1';
const QUESTIONS = `${QUIZ}/questions`;

async function start(...questions: object[]) {
  await open('/quizzes/q1');
  await answer('GET', QUIZ, quiz(7, ...questions));
}

const loadLatest = async (version: number, ...questions: object[]) => {
  await press(en.quiz.loadLatest);
  await answer('GET', QUIZ, quiz(version, ...questions));
};

const field = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
  page.querySelector<T>(selector)!;
const status = () => page.querySelector('[role=status]')?.textContent?.trim();
const alerts = () =>
  [...page.querySelectorAll('[role=alert]')].map((a) => a.textContent?.trim()).join(' ');
const described = (control: Element) =>
  (control.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => page.querySelector(`#${id}`)?.textContent?.trim())
    .join(' ');
const text = (question: Stored) => question.design.rows[0][0].blocks[0].text!;
const questionTexts = () =>
  [...page.querySelectorAll('.questions app-question-summary div .verbatim')].map((p) =>
    p.textContent?.trim(),
  );
/** The answers as read: the name, without the letter before it, and whether it is correct. */
const shownAnswers = (within: Element) =>
  [...within.querySelectorAll('ul li')].map((li) => {
    const name = li.querySelector(':scope > span:not(.tag)')!.textContent!.trim();
    return li.querySelector('.tag')
      ? `${name} (${li.querySelector('.tag')!.textContent!.trim()})`
      : name;
  });

async function check(selector: string) {
  field(selector).click();
  await render();
}

const named = (text: string, number: number) => filled(text, { number });
const url = () => TestBed.inject(Router).url;

function answerConfirm(value: boolean) {
  return vi.spyOn(window, 'confirm').mockReturnValue(value);
}

afterEach(() => {
  vi.restoreAllMocks();
  close();
});

/** Waits for the studio at `address`, and answers what it asks for. */
async function arrived(address: string): Promise<void> {
  await until(() => expect(page.querySelector('app-studio-page')).not.toBeNull());
  expect(url()).toBe(address);
  await answer('GET', QUIZ, quiz(7, capitals));
  await answer('GET', '/api/question-types', { questionTypes: [] });
}

describe('A quiz’s page', () => {
  it('shows the questions as written, naming the correct answers in words', async () => {
    await start(capitals, norway);

    expect(questionTexts()).toEqual([text(capitals), text(norway)]);
    expect(shownAnswers(page.querySelector('.questions')!)).toEqual([
      `Oslo (${editorTexts.editor.correct})`,
      'Bergen',
      `Sant (${editorTexts.editor.correct})`,
      'Falskt',
    ]);
  });

  it('shows each pair with its flag or picture, and a flag with its country’s name', async () => {
    // The test says which map there is, to the page's bar and to the map alike.
    runs(undefined);
    const file = (id: string, file: string) => ({ id, block: 'media', file, width: 3, height: 2 });
    // Sorted into two places. The server takes no sound or video in a drag today; one is named
    // here, for should it ever be there.
    await start({
      ...capitals,
      design: {
        rows: [
          [
            {
              id: 'a1',
              blocks: [
                file('flag', 'aaaa.webp'),
                file('photo', 'photo.jpg'),
                words('city', 'South'),
              ],
            },
          ],
          [
            { id: 'n', blocks: [words('name', 'North'), file('tune', 'tune.mp3')] },
            { id: 'f', blocks: [file('other', 'vvvv.webp'), file('clip', 'clip.mp4')] },
          ],
        ],
        asks: [
          {
            id: 'k1',
            do: 'drag',
            blocks: ['flag', 'photo', 'city'],
            to: ['n', 'f'],
            right: { flag: 'n', photo: 'f', city: 'n' },
          },
        ],
      },
    });
    await until(() =>
      request('GET', '/api/flags').flush({
        flags: [
          { country: 'AA', file: 'aaaa.webp', width: 3, height: 2 },
          { country: 'VV', file: 'vvvv.webp', width: 3, height: 2 },
        ],
      }),
    );
    await render();
    for (const sent of http.match('/api/info')) {
      sent.flush({ message: 'Hi', mapVersion: 'v1' });
    }
    await until(() => request('GET', '/api/map/v1/countries.json').flush(COUNTRIES));
    await until(() => request('GET', '/api/map/v1/facts.json').flush({}));
    await render();

    const pairs = [...page.querySelectorAll('.questions app-question-summary li')];
    const said = pairs.map((li) =>
      li.querySelector('.pair')!.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(said).toEqual(['Large → NorthSound', '→ TinyVideo', 'South → NorthSound']);
    // What a screen reader hears of the pictures, before the countries' names.
    const pictures = pairs.map((li) => [...li.querySelectorAll('img')].map((img) => img.alt));
    expect(pictures).toEqual([
      [en.media.flag],
      [editorTexts.editor.media.picture, en.media.flag],
      [],
    ]);
    expect(pairs[0].querySelector('img')!.getAttribute('src')).toBe('/media/aaaa.webp');
  });

  it('lists each group of choices by itself, with its name and letters from A', async () => {
    const answers = (ids: string[]) => ids.map((id) => ({ id, block: 'text', text: id }));
    const group = (id: string, blocks: string[]) => ({
      id,
      do: 'click',
      blocks,
      pick: 'one',
      right: [blocks[0]],
    });
    await start({
      ...capitals,
      design: {
        rows: [
          [{ id: 't1', blocks: answers(['Which country?']) }],
          [{ id: 'a1', blocks: answers(['Norway', 'Sweden']) }],
          [{ id: 't2', blocks: answers(['Which capital:']) }],
          [{ id: 'a2', blocks: answers(['Oslo', 'Bergen']) }],
          [{ id: 'a3', blocks: answers(['Glomma', 'Dal']) }],
        ],
        asks: [
          group('k1', ['Norway', 'Sweden']),
          group('k2', ['Oslo', 'Bergen']),
          group('k3', ['Glomma', 'Dal']),
        ],
      },
    });

    const letters = [...page.querySelectorAll('.questions app-answer-mark')].map((mark) =>
      mark.textContent!.trim(),
    );
    expect(letters).toEqual(['A', 'B', 'A', 'B', 'A', 'B']);
    const lists = [...page.querySelectorAll('.questions ul')].map((list) =>
      list.getAttribute('aria-label'),
    );
    expect(lists).toEqual(['Which country?', 'Which capital', 'Choice 3']);
    // A name is not said twice: the first is the heading, the others stand at their groups.
    const said = page.querySelector('.questions')!.textContent!;
    expect(said.match(/Which country\?/g)).toHaveLength(1);
    expect(said.match(/Which capital/g)).toHaveLength(1);
    expect(said).toContain('Choice 3');
    expect(shownAnswers(page.querySelector('.questions')!)).toEqual([
      `Norway (${editorTexts.editor.correct})`,
      'Sweden',
      `Oslo (${editorTexts.editor.correct})`,
      'Bergen',
      `Glomma (${editorTexts.editor.correct})`,
      'Dal',
    ]);
  });

  it('shows each thing of a scale with where it belongs', async () => {
    const scaled = (id: string, scale: object, rule: string, values: Record<string, number>) => ({
      ...capitals,
      id,
      design: {
        rows: [
          [
            {
              id: 'a1',
              blocks: [
                { id: 's', block: 'scale', ...scale },
                ...Object.keys(values).map((thing) => ({ id: thing, block: 'text', text: thing })),
              ],
            },
          ],
        ],
        asks: [
          {
            id: 'k1',
            do: 'place',
            blocks: Object.keys(values),
            on: 's',
            rule,
            right: { values },
          },
        ],
      },
    });
    await start(
      scaled('years', { min: -5000, max: 500, years: true }, 'near', { Cleopatra: -30, Rome: 476 }),
      scaled('metres', { min: 0, max: 9000, unit: 'm' }, 'order', { High: 8849, Low: 2 }),
      scaled('words', { low: 'Small', high: 'Large' }, 'order', { Whale: 2, Mouse: 1 }),
    );

    const correct = (said: string) => `${said} (${editorTexts.editor.correct})`;
    const cards = [...page.querySelectorAll('.questions app-question-summary')];
    expect(cards.map(shownAnswers)).toEqual([
      [correct('Cleopatra: 30\u00a0BC'), correct('Rome: 476\u00a0AD')],
      [correct('Low: 2\u00a0m'), correct('High: 8849\u00a0m')],
      [correct('1. Mouse'), correct('2. Whale')],
    ]);
    // Which end the order starts at.
    expect(cards[2].textContent).toContain('Small → Large');
  });

  it('shows the value or the place of a picture on a scale beside the picture', async () => {
    const pictured = (id: string, scale: object, rule: string, value: number) => ({
      ...capitals,
      id,
      design: {
        rows: [
          [
            {
              id: 'a1',
              blocks: [
                { id: 's', block: 'scale', ...scale },
                { id: 'p', block: 'media', file: 'f.jpg', width: 4, height: 3 },
              ],
            },
          ],
        ],
        asks: [
          { id: 'k1', do: 'place', blocks: ['p'], on: 's', rule, right: { values: { p: value } } },
        ],
      },
    });
    await start(
      pictured('near', { min: 0, max: 100 }, 'near', 40),
      pictured('order', { low: 'Small', high: 'Large' }, 'order', 2),
    );

    const items = [...page.querySelectorAll('.questions app-question-summary li')];
    expect(items.map((li) => !!li.querySelector('app-media-preview'))).toEqual([true, true]);
    expect(items.map((li) => li.querySelector('.verbatim')?.textContent?.trim())).toEqual([
      '40',
      '2.',
    ]);
  });

  it('adds and changes a question in the studio', async () => {
    await start(capitals);
    await press(editorTexts.editor.add);
    // The studio is fetched first, and then asks for what it shows.
    await arrived('/quizzes/q1/studio/new');

    await TestBed.inject(Router).navigateByUrl('/quizzes/q1');
    await render();
    await answer('GET', QUIZ, quiz(7, capitals));
    await press(named(editorTexts.editor.editNamed, 1));
    await arrived('/quizzes/q1/studio/a');
  });

  describe('reordering', () => {
    const order = `${QUIZ}/question-order`;

    it('moves a question with buttons, keeping focus on the one pressed', async () => {
      await start(capitals, norway);
      const down = named(editorTexts.editor.moveDownNamed, 1);
      button(down).focus();
      await press(down);
      await press(down);

      const sent = request('PUT', `${order}?version=7`);
      expect(sent.request.body).toEqual({ questionIds: ['b', 'a'] });
      sent.flush(quiz(8, norway, capitals));
      await render();

      expect(questionTexts()).toEqual([text(norway), text(capitals)]);
      expect(status()).toBe(filled(editorTexts.editor.moved, { number: 2 }));
      expect(document.activeElement).toBe(field('#down-a'));
      expect(field('#down-a').getAttribute('aria-disabled')).toBe('true');
      await press(named(editorTexts.editor.moveDownNamed, 2));
      http.expectNone(`${order}?version=8`);
    });

    it('offers the latest version when the quiz has changed', async () => {
      await start(capitals, norway);
      await press(named(editorTexts.editor.moveUpNamed, 2));
      await answer('PUT', `${order}?version=7`, { code: 'quiz_changed' }, 409);

      await loadLatest(9, norway, capitals);

      expect(questionTexts()).toEqual([text(norway), text(capitals)]);
      expect(alerts()).toBe('');
    });
  });

  describe('deleting', () => {
    it('asks first, with the safe choice focused', async () => {
      await start(capitals, norway);
      await press(named(editorTexts.editor.deleteNamed, 1));

      expect(page.textContent).toContain(named(editorTexts.editor.deleteQuestion, 1));
      expect(document.activeElement).toBe(button(editorTexts.editor.cancel));
      await press(editorTexts.editor.cancel);
      expect(document.activeElement).toBe(button(named(editorTexts.editor.deleteNamed, 1)));

      await press(named(editorTexts.editor.deleteNamed, 1));
      await press(editorTexts.editor.confirmDelete);
      await answer('DELETE', `${QUESTIONS}/a?version=7`, quiz(8, norway));

      expect(questionTexts()).toEqual([text(norway)]);
      expect(status()).toBe(editorTexts.editor.deleted);
    });

    it('asks again on the latest version after a change elsewhere', async () => {
      await start(capitals);
      await press(named(editorTexts.editor.deleteNamed, 1));
      await press(editorTexts.editor.confirmDelete);
      await answer('DELETE', `${QUESTIONS}/a?version=7`, { code: 'quiz_changed' }, 409);

      await loadLatest(9, stored('a', 'Changed', ['Oslo', 'Bergen']));
      await press(editorTexts.editor.confirmDelete);

      await answer('DELETE', `${QUESTIONS}/a?version=9`, quiz(10));
    });
  });

  describe('when the quiz turns out to be gone', () => {
    async function pressFocused(name: string) {
      button(name).focus();
      await press(name);
    }

    async function move() {
      await pressFocused(named(editorTexts.editor.moveDownNamed, 1));
      return `${QUIZ}/question-order?version=7`;
    }

    it('moves focus to the message after deleting', async () => {
      await start(capitals, norway);
      await press(named(editorTexts.editor.deleteNamed, 1));
      await pressFocused(editorTexts.editor.confirmDelete);
      await answer('DELETE', `${QUESTIONS}/a?version=7`, { code: 'quiz_not_found' }, 404);

      expect(alerts()).toBe(en.errors.quiz_not_found);
      expect(document.activeElement?.textContent?.trim()).toBe(en.errors.quiz_not_found);
    });

    it('moves focus to the message after moving a question', async () => {
      await start(capitals, norway);
      await answer('PUT', await move(), { code: 'quiz_not_found' }, 404);

      expect(alerts()).toBe(en.errors.quiz_not_found);
      expect(document.activeElement?.textContent?.trim()).toBe(en.errors.quiz_not_found);
    });

    it('leaves focus where the host has gone meanwhile', async () => {
      await start(capitals, norway);
      const url = await move();
      const back = field<HTMLAnchorElement>('a');
      back.focus();
      await answer('PUT', url, { code: 'quiz_not_found' }, 404);

      expect(document.activeElement).toBe(back);
    });
  });

  describe('leaving', () => {
    const leave = async () => {
      const left = await TestBed.inject(Router).navigateByUrl('/nowhere');
      await render();
      return left;
    };

    it('asks while a change is under way, and stays on no', async () => {
      await start(capitals, norway);
      await press(named(editorTexts.editor.moveDownNamed, 1));
      const confirm = answerConfirm(false);

      expect(await leave()).toBe(false);
      expect(confirm).toHaveBeenCalledWith(editorTexts.editor.leave);
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
      await answer('PUT', `${QUIZ}/question-order?version=7`, quiz(8, norway, capitals));
    });

    it('does not ask when nothing is under way', async () => {
      await start(capitals);
      const confirm = answerConfirm(false);

      expect(await leave()).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    });

    it('starts afresh on another quiz', async () => {
      await start(capitals);
      await press(named(editorTexts.editor.deleteNamed, 1));

      await TestBed.inject(Router).navigateByUrl('/quizzes/q2');
      await render();
      fixture.detectChanges();
      await answer('GET', '/api/quizzes/q2', { ...quiz(1), id: 'q2' });

      expect(page.textContent).not.toContain(named(editorTexts.editor.deleteQuestion, 1));
    });
  });

  it('says why the first and last question cannot move further', async () => {
    await start(capitals, norway);

    expect(described(button(named(editorTexts.editor.moveUpNamed, 1)))).toContain(
      editorTexts.editor.isFirst,
    );
    expect(described(button(named(editorTexts.editor.moveDownNamed, 2)))).toContain(
      editorTexts.editor.isLast,
    );
    expect(described(button(named(editorTexts.editor.moveDownNamed, 1)))).not.toContain(
      editorTexts.editor.isLast,
    );
  });

  it('goes to the question that took the place of a deleted one', async () => {
    await start(capitals, norway);
    await press(named(editorTexts.editor.deleteNamed, 1));
    await press(editorTexts.editor.confirmDelete);
    await answer('DELETE', `${QUESTIONS}/a?version=7`, quiz(8, norway));

    expect(document.activeElement?.textContent?.trim()).toBe(text(norway));
    expect(status()).toBe(editorTexts.editor.deleted);
  });

  it('allows no more than 100 questions, and says so', async () => {
    await start(...Array.from({ length: 100 }, (_, i) => ({ ...capitals, id: `n${i}` })));

    const add = button(editorTexts.editor.add);
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(described(add)).toBe(filled(editorTexts.editor.full, { max: 100 }));
    await press(editorTexts.editor.add);
    expect(url()).toBe('/quizzes/q1');
  });

  it('adds and changes nothing from a quiz that may be older than the server’s', async () => {
    await start(capitals, norway);
    await press(named(editorTexts.editor.moveDownNamed, 1));
    await answer('PUT', `${QUIZ}/question-order?version=7`, { code: 'quiz_changed' }, 409);

    for (const name of [editorTexts.editor.add, named(editorTexts.editor.editNamed, 1)]) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
      expect(described(button(name))).toContain(editorTexts.editor.loadFirst);
      await press(name);
    }
    expect(url()).toBe('/quizzes/q1');

    await loadLatest(8, capitals, norway);
    expect(button(editorTexts.editor.add).getAttribute('aria-disabled')).toBe('false');
  });

  it('can try again after an outage', async () => {
    await open('/quizzes/q1');
    await loseConnection('GET', QUIZ);

    await press(en.errors.retry);
    await answer('GET', QUIZ, quiz(7, capitals));

    expect(alerts()).toBe('');
    expect(button(named(editorTexts.editor.editNamed, 1))).toBeTruthy();
  });
});

describe('Renaming in the editor', () => {
  const RENAMED = { ...quiz(8, capitals), title: 'Städer' };
  const rename = () => button(en.quizzes.rename);
  const heading = () => page.querySelector('h1')!.textContent;

  beforeEach(async () => {
    await start(capitals);
    await press(en.quizzes.rename);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    close();
  });

  it('asks for the new title, saves it against the version seen and goes back', async () => {
    expect(document.activeElement).toBe(field('#quiz-title'));
    expect(field('#quiz-title').value).toBe('Huvudstäder');
    await type('#quiz-title', 'Städer');
    await press(en.quizzes.save);
    const sent = request('PATCH', `${QUIZ}?version=7`);
    expect(sent.request.body).toEqual({ title: 'Städer' });
    sent.flush(RENAMED);
    await render();

    expect(heading()).toBe('Städer');
    expect(status()).toBe(filled(en.quizzes.renamed, { title: 'Städer' }));
    expect(document.activeElement).toBe(rename());
  });

  it('holds the questions until it is saved or cancelled, and says so', async () => {
    const edit = button(named(editorTexts.editor.editNamed, 1));
    expect(edit.getAttribute('aria-disabled')).toBe('true');
    expect(described(edit)).toContain(editorTexts.editor.renameFirst);
    await press(named(editorTexts.editor.editNamed, 1));
    expect(url()).toBe('/quizzes/q1');
    expect(status()).toBe(editorTexts.editor.renameFirst);

    await press(en.quizzes.cancel);
    expect(page.querySelector('#quiz-title')).toBeNull();
    expect(document.activeElement).toBe(rename());
  });

  it('keeps the typed title when the quiz changed elsewhere, and can then save it', async () => {
    await type('#quiz-title', 'Mine');
    await press(en.quizzes.save);
    await answer('PATCH', `${QUIZ}?version=7`, { code: 'quiz_changed' }, 409);
    expect(alerts()).toContain(en.errors.quiz_changed);

    await press(en.quiz.loadLatest);
    await answer('GET', QUIZ, RENAMED);
    expect(heading()).toBe('Städer');
    expect(field('#quiz-title').value).toBe('Mine');
    await press(en.quizzes.save);
    await answer('PATCH', `${QUIZ}?version=8`, { ...RENAMED, title: 'Mine', version: 9 });
    expect(heading()).toBe('Mine');
  });

  it('shows a title the server refuses at the field', async () => {
    await type('#quiz-title', 'Bad');
    await press(en.quizzes.save);
    await answer(
      'PATCH',
      `${QUIZ}?version=7`,
      { code: 'validation_failed', errors: [{ pointer: '/title', code: 'invalid' }] },
      400,
    );

    expect(alerts()).toBe(en.errors.field.invalid);
    expect(document.activeElement).toBe(field('#quiz-title'));
  });

  it('moves on to the message when the quiz turns out to be gone', async () => {
    await type('#quiz-title', 'Mine');
    await press(en.quizzes.save);
    await answer('PATCH', `${QUIZ}?version=7`, { code: 'quiz_not_found' }, 404);

    expect(document.activeElement).toBe(page.querySelector('#quiz-gone'));
  });

  it('asks before an unsaved title is left', async () => {
    const confirm = answerConfirm(false);
    await type('#quiz-title', 'Mine');
    await TestBed.inject(Router).navigateByUrl('/quizzes');

    expect(confirm).toHaveBeenCalledWith(editorTexts.editor.leave);
  });
});

describe('Messages where the host is', () => {
  const bar = () => page.querySelector('footer')!.textContent!;

  afterEach(() => close());

  it.each([
    [
      'a move',
      async () => {
        await press(named(editorTexts.editor.moveDownNamed, 1));
        await loseConnection('PUT', `${QUIZ}/question-order?version=7`);
      },
      // Where the focus is after loading the latest: at what the message was about.
      text(capitals),
    ],
    [
      'a deletion',
      async () => {
        await press(named(editorTexts.editor.deleteNamed, 1));
        await press(editorTexts.editor.confirmDelete);
        await loseConnection('DELETE', `${QUESTIONS}/a?version=7`);
      },
      editorTexts.editor.cancel,
    ],
  ])(
    'says in the bottom bar why %s failed, once, and offers the latest',
    async (_case, fail, focused) => {
      await start(capitals, norway);
      await fail();

      expect(bar()).toContain(editorTexts.editor.barNoAnswer);
      expect(bar()).toContain(en.quiz.loadLatest);
      expect(page.querySelectorAll('[role=alert]')).toHaveLength(1);

      await press(en.quiz.loadLatest);
      await answer('GET', QUIZ, quiz(7, capitals, norway));
      expect(page.querySelectorAll('[role=alert]')).toHaveLength(0);
      expect(document.activeElement?.textContent?.trim()).toBe(focused);
    },
  );

  it('says in full why loading the latest failed, which changes nothing', async () => {
    await start(capitals, norway);
    await press(named(editorTexts.editor.moveDownNamed, 1));
    await loseConnection('PUT', `${QUIZ}/question-order?version=7`);

    await press(en.quiz.loadLatest);
    await loseConnection('GET', QUIZ);

    expect(bar()).toContain(en.errors.noAnswer);
    expect(bar()).not.toContain(editorTexts.editor.barNoAnswer);
  });

  it('says there why a pressed button did nothing', async () => {
    await start(capitals, norway);

    await press(named(editorTexts.editor.moveUpNamed, 1));
    expect(status()).toBe(editorTexts.editor.isFirst);
    await press(en.quizzes.rename);
    await press(editorTexts.editor.add);
    expect(status()).toBe(editorTexts.editor.renameFirst);
  });
});

describe('When the login ends while a quiz is edited', () => {
  const bar = () => page.querySelector('footer')!.textContent!;

  it('offers a login in the bottom bar, in a new tab, after a move', async () => {
    await start(capitals, norway);

    await press(named(editorTexts.editor.moveDownNamed, 1));
    await answer('PUT', `${QUIZ}/question-order?version=7`, { code: 'login_required' }, 401);

    expect(bar()).toContain(editorTexts.editor.barLoginEnded);
    const link = page.querySelector('footer a[href^="/api/login"]')!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('href')).toContain('returnTo=%2Flogin%2Fdone');
  });
});

describe('A question answered with a pin', () => {
  it('is listed with its text, and the place that is right', async () => {
    const design = {
      rows: [
        [
          {
            id: 'r',
            blocks: [
              { id: 't', block: 'text', text: 'Var ligger Oslo?' },
              { id: 'm', block: 'map', view: { west: 0, south: 50, east: 30, north: 70 } },
            ],
          },
        ],
      ],
      asks: [{ id: 'k', do: 'pin', blocks: ['m'], right: { lat: 59.9, lon: 10.7, name: 'Oslo' } }],
    };
    await start({
      id: 'p',
      timeLimitSeconds: 30,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      design,
    });
    expect(questionTexts()).toContain('Var ligger Oslo?');
    expect(shownAnswers(page.querySelector('.questions')!)).toEqual([
      `Oslo (${editorTexts.editor.correct})`,
    ]);
    expect(page.querySelector('.questions app-answer-mark')).toBeNull();
  });
});

describe('A question whose answer is written', () => {
  const written = (right?: object) => ({
    ...stored('w', 'Huvudstaden?', []),
    design: {
      rows: [[{ id: 'r', blocks: [words('q', 'Huvudstaden?'), { id: 'f', block: 'field' }] }]],
      asks: [{ id: 'k1', do: 'type', blocks: ['f'], right }],
    },
  });

  it('lists its accepted answers, without letters', async () => {
    await start(written({ texts: ['Oslo', 'Christiania'] }));

    expect(shownAnswers(page.querySelector('.questions')!)).toEqual([
      `Oslo, Christiania (${editorTexts.editor.correct})`,
    ]);
    expect(page.querySelector('.questions app-answer-mark')).toBeNull();
  });
});

describe('Timing', () => {
  const names = editorTexts.editor.timing;
  const withTiming = (version: number, timing: string, ...questions: object[]) => ({
    ...quiz(version, ...questions),
    timing,
  });
  const summaries = () =>
    [...page.querySelectorAll('.questions app-question-summary > p:first-child')].map((p) =>
      p.textContent!.replace(/\s+/g, ' '),
    );
  const seconds = (count: number) => filled(editorTexts.editor.seconds, { seconds: count });
  const choice = (selector: string, value: string) =>
    `${selector} app-timing-choice input[value="${value}"]`;
  const following = () => filled(editorTexts.editor.quizTiming, { timing: names.speed });

  it('sets the quiz’s choice, which reaches the questions that follow it', async () => {
    await start(capitals, { ...norway, timing: 'limit' });
    expect(page.textContent).toContain(following());
    expect(summaries()[0]).toContain(seconds(30));
    expect(summaries()[1]).toContain(filled(editorTexts.editor.secondsNoBonus, { seconds: 20 }));

    await press(editorTexts.editor.changeTimingNamed);
    await check(choice('.changing', 'none'));
    await press(en.quizzes.save);
    const sent = request('PATCH', `${QUIZ}?version=7`);
    expect(sent.request.body).toEqual({ timing: 'none' });
    sent.flush(withTiming(8, 'none', capitals, { ...norway, timing: 'limit' }));
    await render();

    expect(status()).toBe(editorTexts.editor.timingSaved);
    expect(page.textContent).toContain(
      filled(editorTexts.editor.quizTiming, { timing: names.none }),
    );
    expect(summaries()[0]).toContain(editorTexts.editor.noLimit);
    expect(summaries()[0]).not.toContain(seconds(30));
    expect(summaries()[1]).toContain(filled(editorTexts.editor.secondsNoBonus, { seconds: 20 }));
    expect(document.activeElement).toBe(button(editorTexts.editor.changeTimingNamed));
  });

  it('says before saving which points change', async () => {
    // Worth 500 and 1000 points.
    await start(capitals, norway);
    await press(editorTexts.editor.changeTimingNamed);
    const notice = () => page.querySelector('.changing [role=status]')!.textContent!.trim();
    await check(choice('.changing', 'limit'));
    expect(notice()).toBe(filled(editorTexts.editor.pointsChange.toOneOne, { points: '1,000' }));
    await check(choice('.changing', 'speed'));
    expect(notice()).toBe('');
    await check(choice('.changing', 'limit'));
    await press(en.quizzes.save);
    request('PATCH', `${QUIZ}?version=7`).flush(
      withTiming(8, 'limit', capitals, { ...norway, maxPoints: 1 }),
    );
    await render();
    expect(summaries()[1]).toContain(editorTexts.editor.pointOne);
  });

  it('leaves questions with points by number right out of the points that change', async () => {
    const counted = (id: string) => ({
      ...norway,
      id,
      maxPoints: 1000,
      design: { ...norway.design, pointsByCount: [500, 1000] },
    });
    await start(capitals, counted('c'));
    await press(editorTexts.editor.changeTimingNamed);
    await check(choice('.changing', 'limit'));
    expect(page.querySelector('.changing [role=status]')!.textContent!.trim()).toBe('');
    await press(en.quizzes.cancel);
    close();

    await start(norway, counted('c'));
    await press(editorTexts.editor.changeTimingNamed);
    await check(choice('.changing', 'limit'));
    expect(page.querySelector('.changing [role=status]')!.textContent!.trim()).toBe(
      filled(editorTexts.editor.pointsChange.toOneOne, { points: '1,000' }),
    );
  });

  it('keeps one thing at a time while the quiz’s choice is open', async () => {
    await start(capitals);
    await press(editorTexts.editor.changeTimingNamed);

    const rename = button(en.quizzes.rename);
    expect(rename.getAttribute('aria-disabled')).toBe('true');
    expect(page.textContent).toContain(editorTexts.editor.timingFirst);
    await press(named(editorTexts.editor.editNamed, 1));
    expect(url()).toBe('/quizzes/q1');
    await press(en.quizzes.cancel);
    expect(rename.getAttribute('aria-disabled')).toBe('false');
  });

  it('keeps the choice after a refusal, and saves it on the version then loaded', async () => {
    await start(capitals);
    await press(editorTexts.editor.changeTimingNamed);
    await check(choice('.changing', 'limit'));
    await press(en.quizzes.save);
    await answer('PATCH', `${QUIZ}?version=7`, { code: 'quiz_changed' }, 409);
    await loadLatest(9, capitals);

    await press(en.quizzes.save);
    const sent = request('PATCH', `${QUIZ}?version=9`);
    expect(sent.request.body).toEqual({ timing: 'limit' });
    sent.flush(withTiming(10, 'limit', capitals));
    await render();
    expect(status()).toBe(editorTexts.editor.timingSaved);
  });
});
