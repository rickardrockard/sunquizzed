import { Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import en from '../../../public/i18n/en.json';
import editorTexts from './texts.en.json';
import {
  answer,
  button,
  close,
  comesWith,
  filled,
  hasPractised,
  http,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  signedIn,
  type,
  until,
} from '../testing/harness';
import { choices } from '../testing/questions';

const capitals = {
  id: 'q1',
  title: 'Huvudstäder',
  version: 7,
  updatedAt: '2026-12-27T10:15:30Z',
  questionCount: 2,
};
const rivers = {
  ...capitals,
  id: 'q2',
  title: '<b>Rivers</b> {{title}}',
  version: 1,
  questionCount: 0,
};

function quiz(summary: typeof capitals, changes: object = {}) {
  const { questionCount, ...rest } = summary;
  const questions = Array.from({ length: questionCount }, (_, i) => ({
    id: `question${i}`,
    design: choices(`Question ${i}`, ['True', 'False']),
    timeLimitSeconds: 20,
    readingTimeSeconds: 3,
    maxPoints: 1000,
  }));
  return { ...rest, timing: 'speed', questions, ...changes };
}

const latest = (changes: object) => answer('GET', '/api/quizzes/q1', quiz(capitals, changes));

/** Makes the list be fetched again, as a failed create does, while something else is open. */
async function failedCreate(status = 503, code = 'database_unavailable') {
  await type('#new-title', 'Djur');
  await press(en.quizzes.create);
  await answer('POST', '/api/quizzes', { code }, status);
}

const listed = (...quizzes: (typeof capitals)[]) => answer('GET', '/api/quizzes', { quizzes });

const titles = () => [...page.querySelectorAll('.quizzes h2')].map((h) => h.textContent?.trim());
const status = () => page.querySelector('[role=status]')?.textContent?.trim();
const alerts = () =>
  [...page.querySelectorAll('[role=alert]')].map((a) => a.textContent?.trim()).join(' ');

afterEach(close);

describe('Ready-made quizzes', () => {
  const location = () => TestBed.inject(Router).url;
  const europe = {
    id: 'europe-countries',
    title: 'Countries of Europe',
    questionCount: 1,
    parts: 47,
    partsWithoutSmallIslands: 44,
  };
  const named = filled(en.quizzes.startNamed, europe);

  async function openList() {
    comesWith([europe]);
    await open('/quizzes');
    await listed();
  }

  it('makes an own copy, which then is on the list', async () => {
    await openList();
    await press(filled(editorTexts.quizzes.ready.copyNamed, europe));

    const sent = request('POST', '/api/quizzes');
    expect(sent.request.body).toEqual({ readyId: europe.id, language: 'en' });
    sent.flush(quiz(capitals, { title: europe.title }));
    await render();

    expect(titles()).toEqual([europe.title]);
    expect(status()).toBe(filled(editorTexts.quizzes.ready.copied, europe));
  });

  it('counts questions where each thing to name is a question, as with flags', async () => {
    const flags = { id: 'asia-flags', title: 'Flags of Asia', questionCount: 49, parts: 49 };
    comesWith([flags]);
    await open('/quizzes');
    await listed();

    expect(page.textContent).toContain(
      editorTexts.quizzes.ready.questions.replace('{{count}}', '49'),
    );
    expect(page.textContent).not.toContain(
      editorTexts.quizzes.ready.parts.replace('{{count}}', '49'),
    );
  });

  it('leaves out the small island countries when switched off, and says how many are left', async () => {
    await openList();
    const count = (of: number) => editorTexts.quizzes.ready.parts.replace('{{count}}', `${of}`);
    expect(page.textContent).toContain(count(47));

    page.querySelector<HTMLInputElement>('input[role=switch]')!.click();
    await render();

    expect(page.textContent).toContain(count(44));
    // Played first: a copy has the same title, and a start button of its own.
    await press(named);
    const game = request('POST', '/api/games');
    expect(game.request.body).toEqual({ readyId: europe.id, language: 'en', smallIslands: false });
    game.flush({ code: 'database_unavailable' }, { status: 503, statusText: 'Unavailable' });
    await render();
    await press(filled(editorTexts.quizzes.ready.copyNamed, europe));
    const copy = request('POST', '/api/quizzes');
    expect(copy.request.body).toEqual({ readyId: europe.id, language: 'en', smallIslands: false });
    copy.flush(quiz(capitals, { title: europe.title }));
    await render();
  });

  it('can be practised, with the best result of the choice of small islands', async () => {
    const result = { parts: 44, points: 40, maxPoints: 44, at: '2026-12-30T12:00:00Z' };
    signedIn({ kind: 'user', username: 'asa' });
    hasPractised([{ ...result, readyId: europe.id, smallIslands: false, right: 40 }]);
    await openList();
    expect(page.textContent).not.toContain('Best:');

    page.querySelector<HTMLInputElement>('input[role=switch]')!.click();
    await render();
    expect(page.textContent).toContain('Best: 40 of 44 right');

    await press(`Practise “${europe.title}”`);
    await until(() => expect(location()).toBe('/practice/europe-countries?smallIslands=false'));
    await until(() =>
      request('GET', '/api/practice?readyId=europe-countries&language=en&smallIslands=false'),
    );
  });

  it('plays one as it is', async () => {
    await openList();
    await press(named);

    const sent = request('POST', '/api/games');
    expect(sent.request.body).toEqual({ readyId: europe.id, language: 'en' });
    sent.flush({ code: 'database_unavailable' }, { status: 503, statusText: 'Unavailable' });
    await render();

    expect(alerts()).toContain(en.errors.database_unavailable);
    expect(button(named).getAttribute('aria-disabled')).toBe('false');
  });
});

describe('Quiz list', () => {
  const renameCapitals = filled(en.quizzes.renameNamed, capitals);
  const deleteCapitals = filled(en.quizzes.deleteNamed, capitals);

  it('shows that it is loading, then the quizzes as written, each with its own page', async () => {
    await open('/quizzes');
    expect(status()).toBe(en.quizzes.loading);

    await listed(capitals, rivers);

    expect(titles()).toEqual([capitals.title, rivers.title]);
    expect(page.querySelector('.quizzes a')?.getAttribute('href')).toBe('/quizzes/q1');
    expect(page.textContent).toContain(filled(en.quizzes.questionCount, { count: 2 }));
  });

  it('says so when there are no quizzes', async () => {
    await open('/quizzes');
    await listed();

    expect(page.textContent).toContain(en.quizzes.empty);
  });

  it('shows why the list could not be fetched and tries again', async () => {
    await open('/quizzes');
    await answer('GET', '/api/quizzes', { code: 'database_unavailable' }, 503);
    expect(alerts()).toContain(en.errors.database_unavailable);

    await press(en.errors.retry);
    await listed(capitals);

    expect(titles()).toEqual([capitals.title]);
  });

  it('fetches the list when the connection returns', async () => {
    await open('/quizzes');
    await loseConnection('GET', '/api/quizzes');
    expect(alerts()).toContain(en.errors.noAnswer);

    window.dispatchEvent(new Event('online'));
    await render();
    await listed(capitals);

    expect(titles()).toEqual([capitals.title]);
  });

  it('tells quizzes with the same title apart by when they changed', async () => {
    await open('/quizzes');
    await listed(capitals, { ...capitals, id: 'q9', updatedAt: '2020-03-05T10:00:00Z' });

    const described = [...page.querySelectorAll('.quizzes li')].map((item) => {
      const id = item.querySelector('button')!.getAttribute('aria-describedby');
      return page.querySelector(`#${id}`)!.textContent;
    });
    expect(described[1]).toContain('March 5, 2020');
    expect(described[0]).not.toBe(described[1]);
  });

  describe('creating', () => {
    async function create(title: string) {
      await type('#new-title', title);
      await press(en.quizzes.create);
    }

    it('adds the quiz first in the list and empties the field', async () => {
      await open('/quizzes');
      await listed(capitals);

      await create('  Djur  ');
      const sent = request('POST', '/api/quizzes');
      expect(sent.request.body).toEqual({ title: '  Djur  ' });
      sent.flush(quiz({ ...rivers, title: 'Djur' }), { status: 201, statusText: 'Created' });
      await render();

      expect(titles()).toEqual(['Djur', capitals.title]);
      expect(status()).toBe(filled(en.quizzes.created, { title: 'Djur' }));
      expect(page.querySelector<HTMLInputElement>('#new-title')!.value).toBe('');
      expect(alerts()).toBe('');
    });

    it.each([
      ['   ', en.errors.field.required],
      ['x'.repeat(101), filled(en.errors.field.too_long, { max: 100 })],
    ])('explains a title that cannot be sent', async (title, explanation) => {
      await open('/quizzes');
      await listed();

      await create(title);

      const input = page.querySelector('#new-title')!;
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(
        page.querySelector(`#${input.getAttribute('aria-describedby')}`)?.textContent?.trim(),
      ).toBe(explanation);
      expect(document.activeElement).toBe(input);
    });

    it('explains a title the server refuses, next to the field, until it is changed', async () => {
      await open('/quizzes');
      await listed();

      await create('Bad');
      await answer(
        'POST',
        '/api/quizzes',
        { code: 'validation_failed', errors: [{ pointer: '/title', code: 'invalid' }] },
        400,
      );
      expect(alerts()).toBe(en.errors.field.invalid);

      await type('#new-title', 'Good');
      expect(alerts()).toBe('');
    });

    it('asks for a reload when a create is refused for something that is no field', async () => {
      await open('/quizzes');
      await listed();

      await create('Djur');
      await answer('POST', '/api/quizzes', { code: 'malformed_request' }, 400);
      await listed();

      expect(alerts()).toContain(en.errors.reload);
    });

    it('sends only once however often the button is pressed', async () => {
      await open('/quizzes');
      await listed();

      await create('Djur');
      await press(en.quizzes.create);

      await answer('POST', '/api/quizzes', quiz(rivers), 201);
    });

    it.each([
      ['no answer comes', () => loseConnection('POST', '/api/quizzes'), en.errors.noAnswer],
      [
        'the database is lost',
        () => answer('POST', '/api/quizzes', { code: 'database_unavailable' }, 503),
        en.errors.database_unavailable,
      ],
      [
        'the answer lacks the questions',
        () => answer('POST', '/api/quizzes', { id: 'q3', title: 'Djur', version: 1 }, 201),
        en.errors.unexpected,
      ],
      ['a gateway answers', () => answer('POST', '/api/quizzes', null, 502), en.errors.unavailable],
    ])('never sends again when %s, but fetches the list', async (_case, fail, explanation) => {
      await open('/quizzes');
      await listed();

      await create('Djur');
      await fail();

      expect(alerts()).toContain(explanation);
      expect(alerts()).toContain(en.quizzes.checkList);
      await listed({ ...rivers, title: 'Djur' });
      expect(titles()).toEqual(['Djur']);
      expect(page.querySelector<HTMLInputElement>('#new-title')!.value).toBe('Djur');
      http.expectNone({ method: 'POST', url: '/api/quizzes' });
    });
  });

  it('keeps a title typed while the create was under way', async () => {
    await open('/quizzes');
    await listed();
    await type('#new-title', 'First');
    await press(en.quizzes.create);
    await type('#new-title', 'Second');

    await answer('POST', '/api/quizzes', quiz(rivers), 201);

    expect(page.querySelector<HTMLInputElement>('#new-title')!.value).toBe('Second');
  });

  it('does not ask for a title when the emptied field is left after a create', async () => {
    await open('/quizzes');
    await listed();
    await type('#new-title', 'Djur');
    await press(en.quizzes.create);
    await answer('POST', '/api/quizzes', quiz(rivers), 201);

    page.querySelector('#new-title')!.dispatchEvent(new Event('blur'));
    await render();

    expect(alerts()).toBe('');
  });

  it('drops an old create error after a later success', async () => {
    await open('/quizzes');
    await listed(capitals);
    await failedCreate();
    await listed(capitals);

    await press(renameCapitals);
    await press(en.quizzes.save);
    await answer('PATCH', '/api/quizzes/q1?version=7', quiz(capitals, { version: 8 }));

    expect(alerts()).toBe('');
  });

  it('fetches the list again when a success interrupts that', async () => {
    await open('/quizzes');
    await listed(capitals, rivers);
    await press(renameCapitals);
    await press(en.quizzes.save);
    await failedCreate();
    const interrupted = request('GET', '/api/quizzes');

    await answer('PATCH', '/api/quizzes/q1?version=7', quiz(capitals, { version: 8 }));

    expect(interrupted.cancelled).toBe(true);
    const again = http.match('/api/quizzes').filter((r) => !r.cancelled);
    expect(again).toHaveLength(1);
    again[0].flush({ quizzes: [{ ...rivers, title: 'Djur' }, capitals] });
    await render();
    expect(titles()).toEqual(['Djur', capitals.title]);
    // The error appeared during the rename, so it is still news.
    expect(alerts()).toContain(en.quizzes.checkList);
  });

  describe('a list fetched again while a quiz is open', () => {
    const changed = { ...capitals, title: 'B change', version: 8 };

    async function openThenChangeElsewhere(name: string) {
      await open('/quizzes');
      await listed(capitals);
      await press(name);
      await failedCreate();
      await listed(changed);
    }

    it('does not let a rename overwrite the change', async () => {
      await openThenChangeElsewhere(renameCapitals);

      await press(en.quizzes.save);

      await answer('PATCH', '/api/quizzes/q1?version=7', { code: 'quiz_changed' }, 409);
      expect(alerts()).toContain(en.errors.quiz_changed);
    });

    it('does not let a delete remove the changed quiz', async () => {
      await openThenChangeElsewhere(deleteCapitals);

      expect(page.textContent).toContain(filled(en.quizzes.deleteQuestion, capitals));
      await press(en.quizzes.confirmDelete);

      await answer('DELETE', '/api/quizzes/q1?version=7', { code: 'quiz_changed' }, 409);
    });
  });

  describe('faults found in review', () => {
    const url = '/api/quizzes/q1?version=7';

    it('keeps the warning about creating twice while the latest version is loaded', async () => {
      await open('/quizzes');
      await listed(capitals);
      await press(renameCapitals);
      await press(en.quizzes.save);
      await answer('PATCH', url, { code: 'quiz_changed' }, 409);
      await failedCreate();
      await listed(capitals);

      await press(en.quizzes.loadLatest);
      await latest({ version: 9 });

      expect(alerts()).toContain(en.quizzes.checkList);
    });

    it('fetches again when a quiz is created while a fetch is under way', async () => {
      await open('/quizzes');
      await answer('GET', '/api/quizzes', { code: 'database_unavailable' }, 503);
      await type('#new-title', 'Djur');
      await press(en.quizzes.create);
      await press(en.errors.retry);
      const old = request('GET', '/api/quizzes');

      await answer('POST', '/api/quizzes', quiz(rivers), 201);

      expect(old.cancelled).toBe(true);
      await listed(rivers);
      expect(titles()).toEqual([rivers.title]);
    });

    it('keeps the panel and the typed title when a newer list lacks the quiz', async () => {
      await open('/quizzes');
      await listed(capitals);
      await press(renameCapitals);
      await type('#title-q1', 'Capitals');
      await failedCreate();
      await listed(rivers);

      expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Capitals');
      expect(alerts()).toContain(en.quizzes.notListed);
      await press(en.quizzes.cancel);
      expect(titles()).toEqual([rivers.title]);
    });

    it('leaves focus alone when the host has moved on before the answer', async () => {
      await open('/quizzes');
      await listed(capitals);
      await press(renameCapitals);
      await press(en.quizzes.save);
      const elsewhere = page.querySelector<HTMLInputElement>('#new-title')!;
      elsewhere.focus();

      await answer('PATCH', url, quiz(capitals, { version: 8 }));

      expect(document.activeElement).toBe(elsewhere);
    });
  });

  describe('renaming', () => {
    const url = '/api/quizzes/q1?version=7';
    const renamed = quiz(capitals, { title: 'Capitals', version: 8 });

    async function rename(title: string) {
      await open('/quizzes');
      await listed(rivers, capitals);
      await press(renameCapitals);
      expect(document.activeElement).toBe(page.querySelector('#title-q1'));
      await type('#title-q1', title);
      await press(en.quizzes.save);
    }

    it('sends the version seen, and shows the result with the new version', async () => {
      await rename('Capitals');
      const sent = request('PATCH', url);
      expect(sent.request.body).toEqual({ title: 'Capitals' });
      sent.flush(renamed);
      await render();

      expect(titles()).toEqual(['Capitals', rivers.title]);
      const again = filled(en.quizzes.renameNamed, { title: 'Capitals' });
      expect(document.activeElement).toBe(button(again));

      await press(again);
      await press(en.quizzes.save);
      await answer('PATCH', '/api/quizzes/q1?version=8', renamed);
    });

    it('counts the questions of the answer without the info pages', async () => {
      await rename('Capitals');
      const answered = quiz(capitals, { title: 'Capitals', version: 8 });
      const heading = { id: 'page', design: { rows: [], asks: [] } };
      request('PATCH', url).flush({ ...answered, questions: [heading, ...answered.questions] });
      await render();

      expect(page.querySelector('.quizzes')!.textContent).toContain(
        filled(en.quizzes.questionCount, { count: 2 }),
      );
    });

    it('tells of a change elsewhere, loads the latest and keeps what was typed', async () => {
      await rename('Capitals');
      await answer('PATCH', url, { code: 'quiz_changed' }, 409);
      expect(alerts()).toContain(en.errors.quiz_changed);

      await press(en.quizzes.loadLatest);
      await latest({ title: 'Städer', version: 9 });

      expect(status()).toBe(filled(en.quizzes.latestLoaded, { title: 'Städer' }));
      expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Capitals');
      await press(en.quizzes.save);
      await answer('PATCH', '/api/quizzes/q1?version=9', renamed);
      expect(titles()).toEqual(['Capitals', rivers.title]);
    });

    it('lets nothing else be opened while loading the latest, and removes only that quiz', async () => {
      await rename('Capitals');
      await answer('PATCH', url, { code: 'quiz_changed' }, 409);
      await press(en.quizzes.loadLatest);
      const other = filled(en.quizzes.renameNamed, rivers);

      expect(button(other).getAttribute('aria-disabled')).toBe('true');
      await press(other);
      await answer('GET', '/api/quizzes/q1', { code: 'quiz_not_found' }, 404);

      expect(titles()).toEqual([rivers.title]);
    });

    it('can try to load the latest again when that fails', async () => {
      await rename('Capitals');
      await answer('PATCH', url, { code: 'quiz_changed' }, 409);
      await press(en.quizzes.loadLatest);
      await loseConnection('GET', '/api/quizzes/q1');

      expect(alerts()).toContain(en.errors.noAnswer);
      await press(en.quizzes.loadLatest);
      await latest({ version: 9 });
    });

    it('says so when the answer cannot be used', async () => {
      await rename('Capitals');
      await answer('PATCH', url, {});

      expect(alerts()).toContain(en.errors.unexpected);
      expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Capitals');
    });

    it('marks what cannot be used while saving', async () => {
      await rename('Capitals');

      for (const name of [
        en.quizzes.save,
        en.quizzes.cancel,
        filled(en.quizzes.renameNamed, rivers),
        filled(en.quizzes.deleteNamed, rivers),
      ]) {
        expect(button(name).getAttribute('aria-disabled')).toBe('true');
      }
      await answer('PATCH', url, renamed);
    });

    it('removes a quiz that no longer exists', async () => {
      await rename('Capitals');
      await answer('PATCH', url, { code: 'quiz_not_found' }, 404);

      expect(titles()).toEqual([rivers.title]);
      expect(status()).toBe(en.errors.quiz_not_found);
    });

    it('notices a quiz that was gone when the latest was loaded', async () => {
      await rename('Capitals');
      await answer('PATCH', url, { code: 'quiz_changed' }, 409);

      await press(en.quizzes.loadLatest);
      await answer('GET', '/api/quizzes/q1', { code: 'quiz_not_found' }, 404);

      expect(status()).toBe(en.errors.quiz_not_found);
    });

    it('keeps what was typed when no answer comes', async () => {
      await rename('Capitals');
      await loseConnection('PATCH', url);

      expect(alerts()).toContain(en.errors.noAnswer);
      expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Capitals');
    });

    it('keeps the typed title when another quiz is picked while saving', async () => {
      await rename('Capitals');

      await press(filled(en.quizzes.renameNamed, rivers));

      expect(page.querySelector<HTMLInputElement>('#title-q1')!.value).toBe('Capitals');
      await answer('PATCH', url, renamed);
    });

    it('can be left with Escape, returning to the button', async () => {
      await open('/quizzes');
      await listed(capitals);
      await press(renameCapitals);

      page
        .querySelector('#title-q1')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();

      expect(page.querySelector('#title-q1')).toBeNull();
      expect(document.activeElement).toBe(button(renameCapitals));
    });
  });

  describe('deleting', () => {
    const url = '/api/quizzes/q1?version=7';

    async function askToDelete() {
      await open('/quizzes');
      await listed(capitals, rivers);
      await press(deleteCapitals);
    }

    it('asks first, naming the quiz, with the safe choice focused', async () => {
      await askToDelete();

      expect(page.textContent).toContain(filled(en.quizzes.deleteQuestion, capitals));
      expect(document.activeElement).toBe(button(en.quizzes.cancel));
      await press(en.quizzes.cancel);
      expect(document.activeElement).toBe(button(deleteCapitals));
      expect(titles()).toHaveLength(2);
    });

    it('removes the quiz when confirmed', async () => {
      await askToDelete();

      await press(en.quizzes.confirmDelete);
      await answer('DELETE', url, null, 204);

      expect(titles()).toEqual([rivers.title]);
      expect(status()).toBe(filled(en.quizzes.deleted, capitals));
    });

    it('asks again with the latest title after a change elsewhere', async () => {
      await askToDelete();
      await press(en.quizzes.confirmDelete);
      await answer('DELETE', url, { code: 'quiz_changed' }, 409);

      await press(en.quizzes.loadLatest);
      await latest({ title: 'Städer', version: 9 });

      expect(page.textContent).toContain(filled(en.quizzes.deleteQuestion, { title: 'Städer' }));
      await press(en.quizzes.confirmDelete);
      await answer('DELETE', '/api/quizzes/q1?version=9', null, 204);
    });

    it('takes a quiz already deleted as gone', async () => {
      await askToDelete();
      await press(en.quizzes.confirmDelete);
      await answer('DELETE', url, { code: 'quiz_not_found' }, 404);

      expect(titles()).toEqual([rivers.title]);
    });
  });
});

describe('When who is here was not said at first', () => {
  const anna = { username: 'anna' };
  const field = (id: string) => page.querySelector<HTMLInputElement>(id);

  /** The tab comes back into view, and the server now says who this is. */
  async function comeBack(account: object) {
    signedIn(account);
    window.dispatchEvent(new Event('focus'));
    await render();
  }

  async function opened() {
    signedIn(undefined);
    await open('/quizzes');
    await answer('GET', '/api/account', {}, 503);
    await listed(capitals);
  }

  afterEach(() => signedIn(null));

  it('shows a typed title to nobody else', async () => {
    await opened();
    await type('#new-title', 'Secret');

    await comeBack({ username: 'bo' });
    expect(field('#new-title')!.value).toBe('');
    await listed(rivers);

    expect(field('#new-title')!.value).toBe('');
  });

  it('gives the typed title back to the one whose list it is', async () => {
    await opened();
    await type('#new-title', 'Djur');

    await comeBack(anna);
    await listed(capitals, rivers);

    expect(field('#new-title')!.value).toBe('Djur');
  });

  it('says nothing of a rename that is answered for somebody else', async () => {
    await opened();
    await press(filled(en.quizzes.renameNamed, capitals));
    await type('#title-q1', 'Secret');
    await press(en.quizzes.save);

    await comeBack({ username: 'bo' });
    await listed(rivers);
    await answer('PATCH', '/api/quizzes/q1?version=7', quiz(capitals, { title: 'Secret' }));
    await listed(rivers);

    expect(titles()).toEqual([rivers.title]);
    expect(page.textContent).not.toContain('Secret');
  });
});

describe('Quiz page', () => {
  it('shows the quiz of the address', async () => {
    await open('/quizzes/q1');
    expect(status()).toBe(en.quiz.loading);

    await answer('GET', '/api/quizzes/q1', quiz(capitals));

    expect(page.querySelector('h1')?.textContent).toBe(capitals.title);
    expect(page.textContent).toContain(filled(en.quizzes.questionCount, { count: 2 }));
  });

  it('says so when there is no such quiz, with a way back and nothing to retry', async () => {
    await open('/quizzes/nope');
    await answer('GET', '/api/quizzes/nope', { code: 'quiz_not_found' }, 404);

    expect(alerts()).toContain(en.errors.quiz_not_found);
    expect(page.querySelector('h1')?.textContent).toBe(en.quiz.title);
    expect(page.querySelector('main button')).toBeNull();
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/quizzes');
  });

  it('takes a mistyped address as a quiz that does not exist', async () => {
    await open('/quizzes/nope');
    await answer('GET', '/api/quizzes/nope', { code: 'malformed_request' }, 400);

    expect(alerts()).toContain(en.errors.quiz_not_found);
    expect(page.querySelector('main button')).toBeNull();
  });

  it('takes focus on its heading when reached from the list, also once loaded', async () => {
    await open('/quizzes');
    await listed(capitals);
    expect(document.activeElement).toBe(document.body);

    page.querySelector<HTMLAnchorElement>('.quizzes a')!.click();
    await until(() => expect(page.querySelector('app-quiz-page')).not.toBeNull());
    expect(document.activeElement).toBe(page.querySelector('h1'));
    await latest({});

    expect(document.activeElement).toBe(page.querySelector('h1'));
    expect(page.querySelector('h1')?.textContent).toBe(capitals.title);
  });

  it('tries again after a failure', async () => {
    await open('/quizzes/q1');
    await loseConnection('GET', '/api/quizzes/q1');

    await press(en.errors.retry);
    await answer('GET', '/api/quizzes/q1', quiz(capitals));

    expect(page.querySelector('h1')?.textContent).toBe(capitals.title);
  });
});

describe('Starting a game when no more can be under way', () => {
  it('says what to do', async () => {
    await open('/quizzes');
    await listed(capitals);
    await press(filled(en.quizzes.startNamed, capitals));
    await answer('POST', '/api/games', { code: 'too_many_games' }, 409);

    expect(alerts()).toContain(editorTexts.errors.too_many_games);
  });
});

describe('Making a quiz when there is room for no more', () => {
  it('says what to do', async () => {
    await open('/quizzes');
    await listed(capitals);
    await type('#new-title', 'One more');
    await press(en.quizzes.create);
    await answer('POST', '/api/quizzes', { code: 'too_many_quizzes' }, 409);

    expect(alerts()).toContain(editorTexts.errors.too_many_quizzes);
    // The list is read again, in case the quiz was made after all.
    await listed(capitals);
  });
});
