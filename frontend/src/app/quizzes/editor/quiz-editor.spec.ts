import en from '../../../../public/i18n/en.json';
import sv from '../../../../public/i18n/sv.json';
import editorTexts from '../texts.en.json';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  answer,
  button,
  addOld,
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
  type,
} from '../../testing/harness';

const MULTIPLE = '5b0e6a41-9d2c-4f6e-b1a7-3c8d2e9f4a10';
const TRUE_FALSE = '7a3f1c58-2e94-4b07-9c6d-1f5a8b0d3e72';

const multipleChoice = {
  id: MULTIPLE,
  name: 'Multiple choice',
  content: [{ block: 'text' }],
  input: { block: 'choice', multiple: true },
  scoring: { block: 'choice-match' },
};
const trueFalse = {
  id: TRUE_FALSE,
  name: 'True or false',
  content: [{ block: 'text' }],
  input: {
    block: 'choice',
    multiple: false,
    options: [
      { id: 'true', text: 'True' },
      { id: 'false', text: 'False' },
    ],
  },
  scoring: { block: 'choice-match' },
};
const PICK_ONE = '9d4b2e07-6c1a-43f8-a5e2-8b7c0d1f6a35';
const pickOne = {
  id: PICK_ONE,
  name: 'Pick one',
  content: [{ block: 'text' }],
  input: { block: 'choice', multiple: false },
  scoring: { block: 'choice-match' },
};
const questionTypes = [multipleChoice, trueFalse, pickOne];
const NAMES = en.questionType;

const capitals = {
  id: 'a',
  typeId: MULTIPLE,
  content: [{ text: 'Vilka är <b>huvudstäder</b>? {{title}}' }],
  timeLimitSeconds: 30,
  readingTimeSeconds: 3,
  maxPoints: 500,
  input: {
    options: [
      { id: 'a', text: 'Oslo' },
      { id: 'b', text: 'Bergen' },
    ],
  },
  scoring: { correct: ['a'] },
};
const norway = {
  id: 'b',
  typeId: TRUE_FALSE,
  content: [{ text: 'Oslo ligger i Norge' }],
  timeLimitSeconds: 20,
  readingTimeSeconds: 3,
  maxPoints: 1000,
  input: {},
  scoring: { correct: ['true'] },
};

type Stored = typeof capitals | typeof norway;

const quiz = (version: number, ...questions: object[]) => ({
  id: 'q1',
  title: 'Huvudstäder',
  version,
  updatedAt: '2026-12-27T10:15:30Z',
  timing: 'speed',
  questions,
});

const QUIZ = '/api/quizzes/q1';
const QUESTIONS = `${QUIZ}/questions`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function startWith(types: object[], ...questions: object[]) {
  await open('/quizzes/q1');
  await answer('GET', '/api/question-types', { questionTypes: types });
  await answer('GET', QUIZ, quiz(7, ...questions));
}

const start = (...questions: Stored[]) => startWith(questionTypes, ...questions);

/** Loses the answer to adding a question; returns what was sent. */
async function lostAdd(version = 7) {
  const sent = request('POST', `${QUESTIONS}?version=${version}`);
  sent.error(new ProgressEvent('error'));
  await render();
  return sent.request.body;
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
const text = (question: Stored) => question.content[0].text;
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

async function choose(id: string) {
  const select = field<HTMLSelectElement>('#question-type');
  select.value = id;
  select.dispatchEvent(new Event('change'));
  await render();
}

const named = (text: string, number: number) => filled(text, { number });
const editFirst = () => press(named(editorTexts.editor.editNamed, 1));
const save = () => press(editorTexts.editor.save);

function answerConfirm(value: boolean) {
  return vi.spyOn(window, 'confirm').mockReturnValue(value);
}

afterEach(() => {
  vi.restoreAllMocks();
  close();
});

describe('Question editor', () => {
  it('shows the questions as written, naming the correct answers in words', async () => {
    await start(capitals, norway);

    expect(questionTexts()).toEqual([text(capitals), text(norway)]);
    expect(shownAnswers(page.querySelector('.questions')!)).toEqual([
      `Oslo (${editorTexts.editor.correct})`,
      'Bergen',
      `${NAMES[TRUE_FALSE].options.true} (${editorTexts.editor.correct})`,
      NAMES[TRUE_FALSE].options.false,
    ]);
    expect(page.textContent).toContain(NAMES[MULTIPLE].name);
  });

  it('keeps an open draft when the language is changed', async () => {
    await start(capitals);
    await editFirst();
    await type('#question-text', 'Vilka är djur?');
    await type('#question-time', '2,5');

    await press('Svenska');
    await answer('GET', 'i18n/sv.json', sv);

    expect(field<HTMLTextAreaElement>('#question-text').value).toBe('Vilka är djur?');
    expect(field('#question-time').value).toBe('2,5');
    expect(button(sv.editor.save)).toBeTruthy();
    localStorage.clear();
  });

  it('adds a multiple choice question with what the host set', async () => {
    await start();
    await addOld();
    expect(document.activeElement).toBe(field('#question-text'));

    await type('#question-text', 'Vilka är djur?');
    await type('#question-option-a', 'Älg');
    await type('#question-option-b', 'Sten');
    await press(editorTexts.editor.addAnswer);
    await type('#question-option-c', 'Räv');
    await check('#question-option-a-correct');
    await check('#question-option-c-correct');
    await type('#question-time', '45');
    await type('#question-points', '0');
    await save();

    const sent = request('POST', `${QUESTIONS}?version=7`);
    const body = {
      typeId: MULTIPLE,
      timing: null,
      content: [{ text: 'Vilka är djur?' }],
      timeLimitSeconds: 45,
      readingTimeSeconds: 3,
      maxPoints: 0,
      input: {
        options: [
          { id: 'a', text: 'Älg' },
          { id: 'b', text: 'Sten' },
          { id: 'c', text: 'Räv' },
        ],
      },
      scoring: { correct: ['a', 'c'] },
    };
    const { id } = sent.request.body;
    expect(sent.request.body).toEqual({ ...body, id: expect.stringMatching(UUID) });
    sent.flush(quiz(8, { ...body, id }), { status: 201, statusText: 'Created' });
    await render();

    expect(status()).toBe(editorTexts.editor.saved);
    expect(page.querySelector('#question-text')).toBeNull();
    expect(document.activeElement).toBe(button(named(editorTexts.editor.editNamed, 1)));
  });

  it('adds a true or false question with one correct answer', async () => {
    await start(capitals);
    await addOld();
    await choose(TRUE_FALSE);
    await type('#question-text', 'Sant?');
    await check('#question-option-true-correct');
    await check('#question-option-false-correct');
    await save();

    const sent = request('POST', `${QUESTIONS}?version=7`);
    expect(sent.request.body).toEqual({
      id: expect.stringMatching(UUID),
      typeId: TRUE_FALSE,
      timing: null,
      content: [{ text: 'Sant?' }],
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      input: {},
      scoring: { correct: ['false'] },
    });
    sent.flush(quiz(8, capitals, norway));
    await render();
  });

  it('adds a pick one question, where choosing another correct answer replaces the first', async () => {
    await start();
    await addOld();
    await choose(PICK_ONE);
    expect(field<HTMLSelectElement>('#question-type').selectedOptions[0].textContent!.trim()).toBe(
      NAMES[PICK_ONE].name,
    );
    await type('#question-text', 'Which?');
    await type('#question-option-a', 'Oslo');
    await type('#question-option-b', 'Bergen');

    await check('#question-option-a-correct');
    await check('#question-option-b-correct');

    expect(field('#question-option-a-correct').checked).toBe(false);
    expect(field('#question-option-b-correct').checked).toBe(true);
    await save();
    const sent = request('POST', `${QUESTIONS}?version=7`);
    expect(sent.request.body).toMatchObject({ typeId: PICK_ONE, scoring: { correct: ['b'] } });
    sent.flush(quiz(8, { ...sent.request.body }), { status: 201, statusText: 'Created' });
    await render();
  });

  it('keeps the answers of a type the host changes away from and back to', async () => {
    await start();
    await addOld();
    await type('#question-option-a', 'Kept');

    await choose(TRUE_FALSE);
    expect(page.querySelector('#question-option-a')).toBeNull();
    await choose(MULTIPLE);

    expect(field('#question-option-a').value).toBe('Kept');
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  it('keeps the reading time when the type changes', async () => {
    await start();
    await addOld();
    await type('#question-reading', '60');

    for (const id of [PICK_ONE, TRUE_FALSE, MULTIPLE]) {
      await choose(id);
      expect(field('#question-reading').value).toBe('60');
    }
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  describe('changing between multiple choice and pick one', () => {
    const several = { ...capitals, scoring: { correct: ['a', 'b'] } };
    const marks = () =>
      [...page.querySelectorAll<HTMLInputElement>('input[id$="-correct"]')].map((c) => c.checked);
    const texts = () =>
      [
        ...page.querySelectorAll<HTMLInputElement>('.draft input[id^="question-option-"].input'),
      ].map((i) => i.value);
    const hint = () =>
      [...page.querySelectorAll('.draft fieldset > p:not(.field-error)')]
        .map((p) => p.textContent!.trim())
        .join(' ');
    async function discard() {
      answerConfirm(true);
      await press(editorTexts.editor.cancel);
    }

    it('keeps the answers and the mark of a new question, both ways', async () => {
      await start();
      await addOld();
      await type('#question-option-a', 'Oslo');
      await type('#question-option-b', 'Bergen');
      await check('#question-option-b-correct');
      expect(hint()).toBe(editorTexts.editor.markCorrect);

      await choose(PICK_ONE);
      expect(texts()).toEqual(['Oslo', 'Bergen']);
      expect(marks()).toEqual([false, true]);
      expect(hint()).toBe(editorTexts.editor.markOne);

      await choose(MULTIPLE);
      expect(texts()).toEqual(['Oslo', 'Bergen']);
      expect(marks()).toEqual([false, true]);
      await discard();
    });

    it('takes along what was changed in an unsaved question', async () => {
      await start();
      await addOld();
      await choose(PICK_ONE);
      await choose(MULTIPLE);
      await type('#question-option-a', 'Oslo');
      await choose(PICK_ONE);
      await press(editorTexts.editor.addAnswer);
      await type('#question-option-c', 'Molde');
      await check('#question-option-c-correct');

      await choose(MULTIPLE);

      expect(texts()).toEqual(['Oslo', '', 'Molde']);
      expect(marks()).toEqual([false, false, true]);
      await discard();
    });

    it('changes a saved question to pick one and saves it', async () => {
      await start(capitals);
      await editFirst();

      await choose(PICK_ONE);
      expect(marks()).toEqual([true, false]);
      await save();

      const sent = request('PUT', `${QUESTIONS}/a?version=7`);
      const { id, ...rest } = capitals;
      expect(sent.request.body).toEqual({ ...rest, typeId: PICK_ONE, timing: null });
      sent.flush(quiz(8, { id, ...sent.request.body }));
      await render();
    });

    it('keeps no mark of several, says why, and waits for the host to choose', async () => {
      await start(several);
      await editFirst();

      await choose(PICK_ONE);
      expect(texts()).toEqual(['Oslo', 'Bergen']);
      expect(marks()).toEqual([false, false]);
      expect(hint()).toBe(editorTexts.editor.onlyOneCorrect);
      await save();
      http.expectNone(`${QUESTIONS}/a?version=7`);
      expect(alerts()).toContain(en.errors.field.none_correct);
      expect(alerts()).not.toContain(filled(en.errors.field.too_few_correct, { min: 1 }));

      await check('#question-option-b-correct');
      // The reason stays, so that the answers do not move under the next press.
      expect(hint()).toBe(editorTexts.editor.onlyOneCorrect);
      await save();

      const sent = request('PUT', `${QUESTIONS}/a?version=7`);
      expect(sent.request.body).toMatchObject({ typeId: PICK_ONE, scoring: { correct: ['b'] } });
      sent.flush(quiz(8, several));
      await render();
    });

    it('gives the marks back when the host changes back without choosing', async () => {
      await start(several);
      await editFirst();

      await choose(PICK_ONE);
      await type('#question-option-a', 'Os');
      await choose(TRUE_FALSE);
      expect(hint()).toBe('');
      await choose(MULTIPLE);

      expect(texts()).toEqual(['Os', 'Bergen']);
      expect(marks()).toEqual([true, true]);
      await discard();
    });

    it('keeps the choice the host made, when changing back', async () => {
      await start(several);
      await editFirst();

      await choose(PICK_ONE);
      await check('#question-option-b-correct');
      await choose(MULTIPLE);

      expect(marks()).toEqual([false, true]);
      await discard();
    });

    it('has nothing unsaved after a saved question is changed and changed back', async () => {
      await start(several);
      await editFirst();
      const confirmed = answerConfirm(false);

      await choose(PICK_ONE);
      await choose(MULTIPLE);
      await press(editorTexts.editor.cancel);

      expect(confirmed).not.toHaveBeenCalled();
      expect(page.querySelector('#question-text')).toBeNull();
    });

    it('goes by the blocks of the types, whatever their ids', async () => {
      const many = { ...multipleChoice, id: 'c0000000-0000-4000-8000-00000000000a', name: 'Many' };
      const one = { ...pickOne, id: 'c0000000-0000-4000-8000-00000000000b', name: 'One' };
      const judged = {
        ...pickOne,
        id: 'c0000000-0000-4000-8000-00000000000c',
        name: 'Judged otherwise',
        scoring: { block: 'other-match' },
      };
      await startWith([many, one, judged]);
      await addOld();
      await type('#question-option-a', 'Kept');

      await choose(one.id);

      expect(texts()).toEqual(['Kept', '']);
      // A type with another scoring block is not offered, as there is no editor for it.
      expect(page.querySelector(`#question-type option[value="${judged.id}"]`)).toBeNull();
      await discard();
    });
  });

  it('changes a question, keeping what was not touched', async () => {
    await start(capitals);
    await editFirst();
    expect(field('#question-option-a-correct').checked).toBe(true);

    await press(editorTexts.editor.addAnswer);
    await press(named(editorTexts.editor.removeAnswerNamed, 3));
    await type('#question-option-b', 'Stockholm');
    await check('#question-option-b-correct');
    await save();

    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    const { id, ...stored } = capitals;
    expect(sent.request.body.id).toBeUndefined();
    expect(sent.request.body).toEqual({
      ...stored,
      timing: null,
      input: {
        options: [
          { id: 'a', text: 'Oslo' },
          { id: 'b', text: 'Stockholm' },
        ],
      },
      scoring: { correct: ['a', 'b'] },
    });
    sent.flush(quiz(8, { ...capitals, id }));
    await render();
  });

  it('removes an answer before the last one', async () => {
    const errors = vi.spyOn(console, 'error');
    await start(capitals);
    await editFirst();
    await press(editorTexts.editor.addAnswer);
    await type('#question-option-c', 'Umeå');

    await press(named(editorTexts.editor.removeAnswerNamed, 1));

    expect(field('#question-option-b').value).toBe('Bergen');
    expect(field('#question-option-c').value).toBe('Umeå');
    expect(errors).not.toHaveBeenCalled();
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  it('explains what cannot be sent next to each field and sends nothing', async () => {
    await start();
    await addOld();
    await type('#question-time', '4');
    await type('#question-points', '');
    await save();

    const range = filled(en.errors.field.out_of_range, { min: 5, max: 120 });
    expect(described(field('#question-text'))).toBe(en.errors.field.required);
    expect(described(field('#question-option-b'))).toBe(en.errors.field.required);
    expect(described(field('#question-time'))).toBe(range);
    expect(described(field('#question-points'))).toBe(en.errors.field.required);
    expect(described(field<HTMLFieldSetElement>('fieldset'))).toBe(
      filled(en.errors.field.too_few_correct, { min: 1 }),
    );
    expect(document.activeElement).toBe(field('#question-text'));
    http.expectNone(`${QUESTIONS}?version=7`);

    await type('#question-text', 'x'.repeat(301));
    expect(described(field('#question-text'))).toBe(filled(en.errors.field.too_long, { max: 300 }));
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  it('has a reading time of 0 to 60 seconds, and says that the clock starts after it', async () => {
    await start({ ...capitals, readingTimeSeconds: 12 });
    await editFirst();
    const reading = () => field('#question-reading');
    const help = editorTexts.editor.readingTimeHelp;
    expect(reading().value).toBe('12');
    expect(described(reading())).toBe(help);

    for (const [typed, error] of [
      ['61', filled(en.errors.field.out_of_range, { min: 0, max: 60 })],
      ['-1', filled(en.errors.field.out_of_range, { min: 0, max: 60 })],
      ['2,5', en.errors.field.number],
      ['', en.errors.field.required],
    ]) {
      await type('#question-reading', typed);
      await save();
      expect(described(reading())).toBe(`${help} ${error}`);
    }
    http.expectNone(`${QUESTIONS}/a?version=7`);

    await type('#question-reading', '0');
    expect(described(reading())).toBe(help);
    await save();
    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    expect(sent.request.body.readingTimeSeconds).toBe(0);
    sent.flush(
      {
        code: 'validation_failed',
        errors: [
          { pointer: '/readingTimeSeconds', code: 'out_of_range', params: { min: 1, max: 9 } },
        ],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await render();
    expect(described(reading())).toBe(
      `${help} ${filled(en.errors.field.out_of_range, { min: 1, max: 9 })}`,
    );
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  it('shows what the server refuses next to the field, until the field is changed', async () => {
    await start(capitals);
    await editFirst();
    await save();
    await answer(
      'PUT',
      `${QUESTIONS}/a?version=7`,
      {
        code: 'validation_failed',
        errors: [
          { pointer: '/content/0/text', code: 'invalid' },
          { pointer: '/input/options/1/text', code: 'too_long', params: { max: 100 } },
          { pointer: '/scoring/correct/0', code: 'unknown' },
          { pointer: '/maxPoints', code: 'out_of_range', params: { min: 0, max: 400 } },
        ],
      },
      400,
    );

    expect(described(field('#question-text'))).toBe(en.errors.field.invalid);
    expect(described(field('#question-option-b'))).toBe(
      filled(en.errors.field.too_long, { max: 100 }),
    );
    expect(described(field<HTMLFieldSetElement>('fieldset'))).toBe(en.errors.field.unknown);
    expect(described(field('#question-points'))).toBe(
      filled(en.errors.field.out_of_range, { min: 0, max: 400 }),
    );
    expect(document.activeElement).toBe(field('#question-text'));

    await type('#question-option-b', 'Kort');
    expect(field('#question-option-b').getAttribute('aria-invalid')).toBe('false');
    expect(field('#question-text').getAttribute('aria-invalid')).toBe('true');
  });

  it('shows a server fault that belongs to no field', async () => {
    await start(capitals);
    await addOld();
    await type('#question-text', 'Q');
    await choose(TRUE_FALSE);
    await check('#question-option-true-correct');
    await save();

    await answer(
      'POST',
      `${QUESTIONS}?version=7`,
      {
        code: 'validation_failed',
        errors: [{ pointer: '', code: 'too_many', params: { max: 100 } }],
      },
      400,
    );

    expect(alerts()).toContain(filled(editorTexts.editor.full, { max: 100 }));
    expect(alerts()).not.toContain(en.errors.reload);
    expect(field('#question-text').value).toBe('Q');
  });

  it.each([
    [
      'a fault at a place that the form does not have',
      { code: 'validation_failed', errors: [{ pointer: '/newSetting', code: 'required' }] },
    ],
    ['a request that the server cannot read', { code: 'malformed_request' }],
  ])('asks for a reload after %s', async (_case, refusal) => {
    await start(capitals);
    await editFirst();
    await save();

    await answer('PUT', `${QUESTIONS}/a?version=7`, refusal, 400);

    expect(alerts()).toContain(en.errors.reload);
  });

  it('does not ask for a reload when the fault is shown at its field', async () => {
    await start(capitals);
    await editFirst();
    await save();

    await answer(
      'PUT',
      `${QUESTIONS}/a?version=7`,
      { code: 'validation_failed', errors: [{ pointer: '/content/0/text', code: 'invalid' }] },
      400,
    );

    expect(document.body.textContent).not.toContain(en.errors.reload);
  });

  it.each([
    [
      'no answer comes',
      () => loseConnection('PUT', `${QUESTIONS}/a?version=7`),
      en.errors.noAnswer,
    ],
    [
      'the database is lost',
      () => answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'database_unavailable' }, 503),
      en.errors.database_unavailable,
    ],
    [
      'a gateway answers',
      () => answer('PUT', `${QUESTIONS}/a?version=7`, null, 502),
      en.errors.unavailable,
    ],
  ])('keeps what was typed when %s', async (_case, fail, explanation) => {
    await start(capitals);
    await editFirst();
    await type('#question-text', 'New text');
    await save();
    await fail();

    expect(alerts()).toContain(explanation);
    expect(alerts()).toContain(editorTexts.editor.maybeSaved);
    expect(field('#question-text').value).toBe('New text');
    http.expectNone(`${QUESTIONS}/a?version=7`);
  });

  describe('after a refused or lost save', () => {
    const url = `${QUESTIONS}/a?version=7`;
    const mine = { ...capitals, content: [{ text: 'Mine' }] };

    async function refused() {
      await start(capitals, norway);
      await editFirst();
      await type('#question-text', 'Mine');
      await save();
      await answer('PUT', url, { code: 'quiz_changed' }, 409);
      expect(alerts()).toContain(en.errors.quiz_changed);
    }

    it('saves on the latest version when the question is as it was', async () => {
      await refused();
      await loadLatest(9, capitals);

      expect(status()).toBe(editorTexts.editor.stillUnsaved);
      expect(field('#question-text').value).toBe('Mine');
      await save();
      await answer('PUT', `${QUESTIONS}/a?version=9`, quiz(10, mine));
    });

    it('keeps naming the old version until the latest is loaded', async () => {
      await refused();

      await save();

      await answer('PUT', url, { code: 'quiz_changed' }, 409);
    });

    it('shows the other change before it can be overwritten', async () => {
      await refused();
      await loadLatest(9, { ...capitals, content: [{ text: 'Theirs' }] });

      expect(alerts()).toContain(editorTexts.editor.theirs);
      expect(alerts()).toContain('Theirs');
      expect(field('#question-text').value).toBe('Mine');
      answerConfirm(true);
      await press(editorTexts.editor.cancel);
      expect(questionTexts()).toEqual(['Theirs']);
    });

    it('offers what was typed as a new question when it was deleted', async () => {
      await refused();
      await loadLatest(9, norway);

      expect(status()).toBe(editorTexts.editor.deletedElsewhere);
      await save();
      const sent = request('POST', `${QUESTIONS}?version=9`);
      expect(sent.request.body.content).toEqual([{ text: 'Mine' }]);
      sent.flush(quiz(10, norway, { ...mine, id: 'c' }));
      await render();
    });

    it('sees that a lost save went through', async () => {
      await start(capitals);
      await editFirst();
      await type('#question-text', 'Mine');
      await save();
      await loseConnection('PUT', url);
      await loadLatest(8, mine);

      expect(status()).toBe(editorTexts.editor.alreadySaved);
      expect(page.querySelector('#question-text')).toBeNull();
    });

    it('does not add a question twice when the answer to adding it was lost', async () => {
      await start(norway);
      await addOld();
      await choose(TRUE_FALSE);
      await type('#question-text', 'New');
      await check('#question-option-true-correct');
      await save();
      const { id } = await lostAdd();
      await loadLatest(8, norway, { ...norway, id, content: [{ text: 'New' }] });

      expect(status()).toBe(editorTexts.editor.alreadySaved);
      expect(questionTexts()).toHaveLength(2);
    });

    it('does not take an older question with the same content for the new one', async () => {
      await start(norway);
      await addOld();
      await choose(TRUE_FALSE);
      await type('#question-text', text(norway));
      await check('#question-option-true-correct');
      await save();
      await lostAdd();
      await loadLatest(7, norway);

      expect(field('#question-text').value).toBe(text(norway));
      answerConfirm(true);
      await press(editorTexts.editor.cancel);
    });

    it('can try again when loading the latest fails', async () => {
      await refused();
      await press(en.quiz.loadLatest);
      await loseConnection('GET', QUIZ);

      expect(alerts()).toContain(en.errors.noAnswer);
      expect(field('#question-text').value).toBe('Mine');
      await loadLatest(9, capitals);
    });

    it('keeps the text when the quiz is gone', async () => {
      await refused();
      await press(en.quiz.loadLatest);
      await answer('GET', QUIZ, { code: 'quiz_not_found' }, 404);

      expect(alerts()).toContain(en.errors.quiz_not_found);
      expect(field('#question-text').value).toBe('Mine');
    });
  });

  describe('a new question whose answer was lost', () => {
    const post = (version: number) => `${QUESTIONS}?version=${version}`;
    const saved = (id: string, written: string) => ({
      ...norway,
      id,
      content: [{ text: written }],
    });

    async function write(text: string) {
      await start();
      await addOld();
      await choose(TRUE_FALSE);
      await type('#question-text', text);
      await check('#question-option-true-correct');
      await save();
    }

    it('is recognised after a correction was refused, and is then changed', async () => {
      await write('Frist');
      const { id } = await lostAdd();
      await type('#question-text', 'First');
      await save();
      const again = request('POST', post(7));
      expect(again.request.body.id).toBe(id);
      again.flush({ code: 'quiz_changed' }, { status: 409, statusText: 'Conflict' });
      await render();

      await loadLatest(8, saved(id, 'Frist'));

      expect(status()).toBe(editorTexts.editor.savedButNewer);
      expect(alerts()).toBe('');
      expect(field('#question-text').value).toBe('First');
      await save();
      await answer('PUT', `${QUESTIONS}/${id}?version=8`, quiz(9, saved(id, 'First')));
      expect(questionTexts()).toEqual(['First']);
    });

    it('shows the change another window made to it meanwhile', async () => {
      await write('Mine');
      const { id } = await lostAdd();

      await loadLatest(9, saved(id, 'Theirs'));

      expect(alerts()).toContain(editorTexts.editor.theirs);
      expect(alerts()).toContain('Theirs');
      expect(status()).not.toBe(editorTexts.editor.stillUnsaved);
      await save();
      await answer('PUT', `${QUESTIONS}/${id}?version=9`, quiz(10, saved(id, 'Mine')));
    });

    it('keeps its id through another type and another attempt', async () => {
      await write('Q');
      const { id } = await lostAdd();
      await choose(MULTIPLE);
      await choose(TRUE_FALSE);
      await loadLatest(7);

      await save();

      expect((await lostAdd()).id).toBe(id);
    });

    it('can still be checked after the question is cancelled', async () => {
      await write('Gone?');
      const { id } = await lostAdd();
      answerConfirm(true);

      await press(editorTexts.editor.cancel);

      expect(alerts()).toContain(editorTexts.editor.outdated);
      await loadLatest(8, saved(id, 'Gone?'));
      expect(questionTexts()).toEqual(['Gone?']);
      expect(alerts()).toBe('');
    });

    it('gets an id also where randomUUID is missing, as over plain http', async () => {
      const real = crypto;
      vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });

      await write('Q');

      const { id } = await lostAdd();
      expect(id).toMatch(UUID);
      vi.unstubAllGlobals();
    });
  });

  it('does not take its own earlier save of a question for another change', async () => {
    const url = `${QUESTIONS}/a?version=7`;
    await start(capitals);
    await editFirst();
    await type('#question-text', 'Frist');
    await save();
    await loseConnection('PUT', url);
    await type('#question-text', 'First');
    await save();
    await answer('PUT', url, { code: 'quiz_changed' }, 409);

    await loadLatest(8, { ...capitals, content: [{ text: 'Frist' }] });

    expect(status()).toBe(editorTexts.editor.savedButNewer);
    expect(alerts()).toBe('');
  });

  describe('a refusal that arrives after the host has typed on', () => {
    const url = `${QUESTIONS}/a?version=7`;
    const refuse = (pointer: string) =>
      answer(
        'PUT',
        url,
        { code: 'validation_failed', errors: [{ pointer, code: 'invalid' }] },
        400,
      );

    it('does not mark the corrected value, and says that it is not saved', async () => {
      await start(capitals);
      await editFirst();
      await type('#question-text', 'bad');
      await save();
      await type('#question-text', 'good');

      await refuse('/content/0/text');

      expect(field('#question-text').getAttribute('aria-invalid')).toBe('false');
      expect(status()).toBe(editorTexts.editor.refusedEarlier);
      await save();
      await answer('PUT', url, quiz(8, { ...capitals, content: [{ text: 'good' }] }));
    });

    it('does not move a fault to another answer when one was removed', async () => {
      await start(capitals);
      await editFirst();
      await press(editorTexts.editor.addAnswer);
      await type('#question-option-c', 'Umeå');
      await save();
      await press(named(editorTexts.editor.removeAnswerNamed, 1));

      await refuse('/input/options/1/text');

      expect(field('#question-option-b').getAttribute('aria-invalid')).toBe('true');
      expect(field('#question-option-c').getAttribute('aria-invalid')).toBe('false');
      answerConfirm(true);
      await press(editorTexts.editor.cancel);
    });
  });

  it('drops the warning about the other window once that change is replaced', async () => {
    await start(capitals);
    await editFirst();
    await type('#question-text', 'Mine');
    await save();
    await answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'quiz_changed' }, 409);
    await loadLatest(9, { ...capitals, content: [{ text: 'Theirs' }] });
    await save();
    await type('#question-text', 'Mine again');

    await answer(
      'PUT',
      `${QUESTIONS}/a?version=9`,
      quiz(10, { ...capitals, content: [{ text: 'Mine' }] }),
    );

    expect(status()).toBe(editorTexts.editor.savedButNewer);
    expect(alerts()).toBe('');
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  it('keeps what was typed while a save was under way', async () => {
    await start(capitals);
    await editFirst();
    await type('#question-text', 'First');
    await save();
    await save();
    await type('#question-text', 'Second');

    await answer(
      'PUT',
      `${QUESTIONS}/a?version=7`,
      quiz(8, { ...capitals, content: [{ text: 'First' }] }),
    );

    expect(status()).toBe(editorTexts.editor.savedButNewer);
    await save();
    await answer(
      'PUT',
      `${QUESTIONS}/a?version=8`,
      quiz(9, { ...capitals, content: [{ text: 'Second' }] }),
    );
  });

  it('keeps typing in a new question that was saved meanwhile', async () => {
    await start();
    await addOld();
    await choose(TRUE_FALSE);
    await type('#question-text', 'First');
    await check('#question-option-true-correct');
    await save();
    await type('#question-text', 'Second');

    const sent = request('POST', `${QUESTIONS}?version=7`);
    const { id } = sent.request.body;
    sent.flush(quiz(8, { ...norway, id, content: [{ text: 'First' }] }), {
      status: 201,
      statusText: 'Created',
    });
    await render();

    expect(field('#question-text').value).toBe('Second');
    expect(document.activeElement).toBe(field('#question-text'));
    await save();
    await answer(
      'PUT',
      `${QUESTIONS}/${id}?version=8`,
      quiz(9, { ...norway, id, content: [{ text: 'Second' }] }),
    );
  });

  it('shows the other change in the form when the host had changed nothing', async () => {
    await start(capitals);
    await editFirst();
    await save();
    await answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'quiz_changed' }, 409);

    await loadLatest(9, { ...capitals, content: [{ text: 'Theirs' }] });

    expect(status()).toBe(editorTexts.editor.changedElsewhere);
    expect(field('#question-text').value).toBe('Theirs');
  });

  it('says only that a number cannot be read when it cannot', async () => {
    await start(capitals);
    await editFirst();
    const time = field('#question-time');
    Object.defineProperty(time, 'validity', { value: { badInput: true } });
    await type('#question-time', '');
    await save();

    expect(described(time)).toBe(en.errors.field.number);
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  it('does not take focus from where the host has gone when a save is answered', async () => {
    await start(capitals);
    await editFirst();
    await save();
    const back = field<HTMLAnchorElement>('a');
    back.focus();

    await answer('PUT', `${QUESTIONS}/a?version=7`, quiz(8, capitals));

    expect(document.activeElement).toBe(back);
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

      await loadLatest(9, { ...capitals, content: [{ text: 'Changed' }] });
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

    it('asks when something is unsaved, and stays on no', async () => {
      await start(capitals);
      await editFirst();
      await type('#question-text', 'Unsaved');
      const confirm = answerConfirm(false);

      expect(await leave()).toBe(false);
      expect(confirm).toHaveBeenCalledWith(editorTexts.editor.leave);
      expect(field('#question-text').value).toBe('Unsaved');

      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);

      confirm.mockReturnValue(true);
      expect(await leave()).toBe(true);
    });

    it('does not ask when nothing was changed', async () => {
      await start(capitals);
      await editFirst();
      const confirm = answerConfirm(false);

      expect(await leave()).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    });

    it('asks while a save is under way', async () => {
      await start(capitals, norway);
      await press(named(editorTexts.editor.moveDownNamed, 1));
      const confirm = answerConfirm(false);

      expect(await leave()).toBe(false);
      expect(confirm).toHaveBeenCalled();
      await answer('PUT', `${QUIZ}/question-order?version=7`, quiz(8, norway, capitals));
    });

    it('asks before the open question is cancelled, also with Escape', async () => {
      await start(capitals);
      await editFirst();
      await type('#question-text', 'Unsaved');
      answerConfirm(false);

      field('#question-text').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await render();

      expect(field('#question-text').value).toBe('Unsaved');
    });

    it('starts afresh on another quiz', async () => {
      await start(capitals);
      await editFirst();

      await TestBed.inject(Router).navigateByUrl('/quizzes/q2');
      await render();
      fixture.detectChanges();
      await answer('GET', '/api/question-types', { questionTypes });
      await answer('GET', '/api/quizzes/q2', { ...quiz(1), id: 'q2' });

      expect(page.querySelector('#question-text')).toBeNull();
    });
  });

  it('allows no more than six answers', async () => {
    await start();
    await addOld();
    for (let count = 2; count < 6; count++) {
      await press(editorTexts.editor.addAnswer);
    }

    expect(page.querySelectorAll('[id^=question-option-][type=text]')).toHaveLength(6);
    // The button stays, says that it cannot be used and why.
    const add = button(editorTexts.editor.addAnswer);
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(described(add)).toBe(filled(editorTexts.editor.answersFull, { max: 6 }));
    add.click();
    await render();
    expect(page.querySelectorAll('[id^=question-option-][type=text]')).toHaveLength(6);
  });

  it.each([
    ['the time limit', '#question-time', '20.5'],
    ['the points', '#question-points', '999.5'],
  ])('asks for a whole number when %s has decimals', async (_case, selector, value) => {
    await start();
    await addOld();
    await type('#question-text', 'New');
    await type('#question-option-a', 'Ja');
    await type('#question-option-b', 'Nej');
    await check('#question-option-a-correct');
    await type(selector, value);
    await save();

    expect(alerts()).toBe(en.errors.field.number);
    expect(described(field(selector))).toBe(en.errors.field.number);
  });

  it('says why a question cannot be changed, moved or added while one is open', async () => {
    await start(capitals, norway);
    await editFirst();
    const reason = filled(editorTexts.editor.oneAtATime, { number: 1 });

    for (const name of [
      named(editorTexts.editor.editNamed, 2),
      named(editorTexts.editor.moveUpNamed, 2),
      named(editorTexts.editor.deleteNamed, 2),
      editorTexts.editor.add,
    ]) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
      expect(described(button(name))).toContain(reason);
      button(name).click();
    }
    await render();
    expect(page.querySelectorAll('form')).toHaveLength(1);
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

  it('shows a refusal of the type at the type, until another is chosen', async () => {
    await start(capitals);
    await editFirst();
    await save();
    await answer(
      'PUT',
      `${QUESTIONS}/a?version=7`,
      { code: 'validation_failed', errors: [{ pointer: '/typeId', code: 'unknown' }] },
      400,
    );

    const select = field<HTMLSelectElement>('#question-type');
    expect(described(select)).toBe(en.errors.field.unknown);
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(select);
    expect(status()).toBe('');

    await choose(TRUE_FALSE);
    expect(select.getAttribute('aria-invalid')).toBe('false');
    answerConfirm(true);
    await press(editorTexts.editor.cancel);
  });

  describe('a type of its own', () => {
    const pick = {
      id: 'c0000000-0000-4000-8000-000000000001',
      name: 'Pick one <of>',
      content: [{ block: 'text' }],
      input: {
        block: 'choice',
        multiple: false,
        options: [
          { id: 'yes', text: 'Ja' },
          { id: 'no', text: 'Nej' },
        ],
      },
      scoring: { block: 'choice-match' },
    };
    const single = {
      ...pick,
      id: 'c0000000-0000-4000-8000-000000000002',
      name: 'One of several',
      input: { block: 'choice', multiple: false },
    };
    const two = {
      ...multipleChoice,
      id: 'c0000000-0000-4000-8000-000000000003',
      name: 'Two texts',
      content: [{ block: 'text' }, { block: 'text' }],
    };
    const asked = {
      ...capitals,
      typeId: two.id,
      content: [{ text: 'Read this' }, { text: 'Then answer' }],
    };

    it('shows the stored name and options when there is no translation', async () => {
      await startWith([pick], {
        ...norway,
        typeId: pick.id,
        scoring: { correct: ['no'] },
      });

      expect(page.querySelector('.questions')!.textContent).toContain('Pick one <of>');
      expect(shownAnswers(page.querySelector('.questions')!)).toContain(
        `Nej (${editorTexts.editor.correct})`,
      );
      await editFirst();
      expect(field<HTMLSelectElement>('#question-type').textContent?.trim()).toBe('Pick one <of>');
      expect(field('#question-option-no-correct').type).toBe('radio');
      expect(field('#question-option-no-correct').labels![0].textContent?.trim()).toBe('Nej');
      await press(editorTexts.editor.cancel);
    });

    it('lets one answer be correct when the player may pick only one', async () => {
      await startWith([single]);
      await addOld();
      await type('#question-text', 'Q');
      await type('#question-option-a', 'A');
      await type('#question-option-b', 'B');
      await check('#question-option-a-correct');
      await check('#question-option-b-correct');
      await save();

      const sent = request('POST', `${QUESTIONS}?version=7`);
      expect(sent.request.body.scoring).toEqual({ correct: ['b'] });
      sent.flush(quiz(8));
      await render();
    });

    it('edits every content block and sends all back', async () => {
      await startWith([two], asked);
      expect(questionTexts()).toEqual(['Read this', 'Then answer']);
      await editFirst();
      expect(document.activeElement).toBe(field('#question-text'));

      await type('#question-2-text', 'Then choose');
      await save();

      const sent = request('PUT', `${QUESTIONS}/a?version=7`);
      expect(sent.request.body.content).toEqual([{ text: 'Read this' }, { text: 'Then choose' }]);
      sent.flush(quiz(8, asked));
      await render();
    });

    it('keeps content values in order through another type and back', async () => {
      await startWith([two, multipleChoice], asked);
      await editFirst();

      await choose(MULTIPLE);
      expect(field('#question-text').value).toBe('Read this');
      expect(page.querySelector('#question-2-text')).toBeNull();
      await type('#question-text', 'Changed');
      await choose(two.id);

      expect(field('#question-text').value).toBe('Changed');
      expect(field('#question-2-text').value).toBe('Then answer');
      answerConfirm(true);
      await press(editorTexts.editor.cancel);
    });

    it('shows a server fault at the content block it names, and others generally', async () => {
      await startWith([two], asked);
      await editFirst();
      await save();
      await answer(
        'PUT',
        `${QUESTIONS}/a?version=7`,
        {
          code: 'validation_failed',
          errors: [
            { pointer: '/content/1/text', code: 'invalid' },
            { pointer: '/content', code: 'too_many', params: { max: 2 } },
          ],
        },
        400,
      );

      expect(described(field('#question-2-text'))).toBe(en.errors.field.invalid);
      expect(field('#question-text').getAttribute('aria-invalid')).toBe('false');
      expect(alerts()).toContain(filled(en.errors.field.too_many, { max: 2 }));
    });
  });

  describe('a question with a part that is not known here', () => {
    const odd = (id: string, change: object) => ({ ...multipleChoice, id, ...change });
    const picture = odd('picture', { content: [{ block: 'text' }, { block: 'image' }] });
    const drag = odd('drag', { input: { block: 'drag' } });
    const points = odd('points', { scoring: { block: 'closest' } });
    const as = (typeId: string, change: object = {}) => ({ ...capitals, typeId, ...change });

    it.each([
      [
        'a content block',
        as('picture', { content: [{ text: 'Seen' }, { url: 'x' }] }),
        ['Oslo (Correct)', 'Bergen'],
      ],
      ['the input block', as('drag', { content: [{ text: 'Seen' }] }), []],
      ['the scoring block', as('points', { content: [{ text: 'Seen' }] }), ['Oslo', 'Bergen']],
      ['the type', as('nowhere', { content: [{ text: 'Seen' }] }), []],
    ])(
      'shows what it can when it is %s, and only moves or deletes',
      async (_case, question, answers) => {
        await startWith([picture, drag, points, trueFalse], question, norway);
        const item = page.querySelector('.questions li')!;

        expect(item.textContent).toContain(editorTexts.editor.partMissing);
        expect(item.textContent).toContain(editorTexts.editor.cannotEdit);
        expect(shownAnswers(item)).toEqual(answers);
        expect(() => button(named(editorTexts.editor.editNamed, 1))).toThrow();
        expect(button(named(editorTexts.editor.moveDownNamed, 1))).toBeTruthy();
        expect(button(named(editorTexts.editor.deleteNamed, 1))).toBeTruthy();

        await addOld();
        const offered = [...page.querySelectorAll('option')].map((option) => option.value);
        expect(offered).toEqual([TRUE_FALSE]);
        await press(editorTexts.editor.cancel);
      },
    );

    it('does not open one whose content does not match its type', async () => {
      await start({ ...capitals, content: [{ text: 'One' }, { text: 'Two' }] });

      expect(() => button(named(editorTexts.editor.editNamed, 1))).toThrow();
    });

    it('closes an untouched draft when another window made it one', async () => {
      await startWith([multipleChoice, drag], capitals);
      await editFirst();
      await save();
      await answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'quiz_changed' }, 409);

      await loadLatest(9, as('drag'));

      expect(status()).toBe(editorTexts.editor.changedElsewhere);
      expect(page.querySelector('#question-text')).toBeNull();
    });

    it('never replaces one that another window made it, but saves a new question', async () => {
      await startWith([multipleChoice, picture], capitals);
      await editFirst();
      await type('#question-text', 'Mine');
      await save();
      await answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'quiz_changed' }, 409);
      const theirs = as('picture', { content: [{ text: 'Theirs' }, { url: 'x' }] });

      await loadLatest(9, theirs);

      expect(status()).toBe(editorTexts.editor.changedToUneditable);
      expect(field('#question-text').value).toBe('Mine');
      expect(questionTexts()).toEqual(['Theirs']);
      await save();
      const sent = request('POST', `${QUESTIONS}?version=9`);
      expect(sent.request.body.id).toMatch(UUID);
      expect(sent.request.body.content).toEqual([{ text: 'Mine' }]);
      sent.flush(quiz(10, theirs, { ...capitals, id: sent.request.body.id }));
      await render();
      expect(status()).toBe(editorTexts.editor.saved);
    });

    it('gives a new question another id when its own was taken over by one', async () => {
      await startWith([multipleChoice, picture]);
      await addOld();
      await type('#question-text', 'Mine');
      await type('#question-option-a', 'A');
      await type('#question-option-b', 'B');
      await check('#question-option-a-correct');
      await save();
      const { id } = await lostAdd();
      const theirs = as('picture', { id, content: [{ text: 'Theirs' }, { url: 'x' }] });

      await loadLatest(9, theirs);
      await save();

      const sent = request('POST', `${QUESTIONS}?version=9`);
      expect(sent.request.body.id).toMatch(UUID);
      expect(sent.request.body.id).not.toBe(id);
      sent.flush(quiz(10, theirs));
      await render();
    });
  });

  describe('while the question types are not there', () => {
    const item = (n: number) => page.querySelectorAll('.questions li')[n];
    const unreadable = { ...capitals, id: 'u', content: [{ url: 'x' }] };

    async function startWithout(...questions: object[]) {
      await open('/quizzes/q1');
      await answer('GET', QUIZ, quiz(7, ...questions));
    }

    it('shows the stored text while they load and after that failed, and offers a retry', async () => {
      await startWithout(capitals, { ...capitals, id: 'm', content: [{ text: 'Seen' }, {}] });
      const both = () => {
        expect(questionTexts()).toEqual([text(capitals), 'Seen']);
        expect(item(0).textContent).not.toContain(editorTexts.editor.partMissing);
        expect(item(1).textContent).toContain(editorTexts.editor.partMissing);
        expect(button(named(editorTexts.editor.deleteNamed, 1))).toBeTruthy();
      };
      both();

      await loseConnection('GET', '/api/question-types');
      both();
      await press(en.errors.retry);
      await answer('GET', '/api/question-types', { questionTypes });

      expect(item(0).textContent).toContain('Oslo');
    });

    it('does not offer to delete a question of which nothing is shown', async () => {
      await startWithout(unreadable);
      const nothingShown = () => {
        expect(item(0).textContent).toContain(editorTexts.editor.partMissing);
        expect(() => button(named(editorTexts.editor.deleteNamed, 1))).toThrow();
      };
      nothingShown();
      await loseConnection('GET', '/api/question-types');
      nothingShown();
    });
  });

  describe('after cancelling a question that may have been saved', () => {
    const add = () => button(editorTexts.editor.add);
    const editButton = () => button(named(editorTexts.editor.editNamed, 1));

    it('adds no question until the latest version is loaded, so none twice', async () => {
      await start();
      await addOld();
      await choose(TRUE_FALSE);
      await type('#question-text', 'New');
      await check('#question-option-true-correct');
      await save();
      const { id } = await lostAdd();
      answerConfirm(true);
      await press(editorTexts.editor.cancel);

      expect(add().getAttribute('aria-disabled')).toBe('true');
      expect(described(add())).toBe(editorTexts.editor.loadFirst);
      expect(document.activeElement?.hasAttribute('data-add')).toBe(true);
      await addOld();
      expect(page.querySelector('#question-text')).toBeNull();

      await loadLatest(8, { ...norway, id, content: [{ text: 'New' }] });
      expect(add().getAttribute('aria-disabled')).toBe('false');
      expect(page.textContent).not.toContain(editorTexts.editor.loadFirst);
    });

    it('edits no question until then, so its own save is not taken for another', async () => {
      await start(capitals);
      await editFirst();
      await type('#question-text', 'Mine');
      await save();
      await loseConnection('PUT', `${QUESTIONS}/a?version=7`);
      answerConfirm(true);
      await press(editorTexts.editor.cancel);

      expect(editButton().getAttribute('aria-disabled')).toBe('true');
      expect(described(editButton())).toContain(editorTexts.editor.loadFirst);
      await editFirst();
      expect(page.querySelector('#question-text')).toBeNull();

      await loadLatest(8, { ...capitals, content: [{ text: 'Mine' }] });
      await editFirst();
      expect(field('#question-text').value).toBe('Mine');
      await save();
      await answer('PUT', `${QUESTIONS}/a?version=8`, quiz(9, capitals));
      expect(alerts()).toBe('');
    });

    it('goes on saying that the quiz is gone', async () => {
      await start(capitals);
      await editFirst();
      await save();
      await answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'quiz_not_found' }, 404);

      await press(editorTexts.editor.cancel);

      expect(alerts()).toBe(en.errors.quiz_not_found);
      expect(() => button(en.quiz.loadLatest)).toThrow();
      expect(document.activeElement?.textContent?.trim()).toBe(en.errors.quiz_not_found);
    });

    it('says so also when loading the latest showed that the quiz is gone', async () => {
      await start(capitals);
      await editFirst();
      await save();
      await answer('PUT', `${QUESTIONS}/a?version=7`, { code: 'quiz_changed' }, 409);
      await press(en.quiz.loadLatest);
      await answer('GET', QUIZ, { code: 'quiz_not_found' }, 404);

      await press(editorTexts.editor.cancel);

      expect(alerts()).toBe(en.errors.quiz_not_found);
      expect(() => button(en.quiz.loadLatest)).toThrow();
      expect(document.activeElement?.textContent?.trim()).toBe(en.errors.quiz_not_found);
    });

    it('explains the disabled buttons also in a full quiz', async () => {
      const many = Array.from({ length: 100 }, (_, i) => ({ ...capitals, id: `n${i}` }));
      await start(...many);
      await press(named(editorTexts.editor.moveDownNamed, 1));
      await answer('PUT', `${QUIZ}/question-order?version=7`, { code: 'quiz_changed' }, 409);

      expect(described(button(named(editorTexts.editor.editNamed, 1)))).toContain(
        editorTexts.editor.loadFirst,
      );
    });
  });

  it('shows why the question types could not be fetched and tries again', async () => {
    await open('/quizzes/q1');
    await answer('GET', QUIZ, quiz(7, capitals));
    await loseConnection('GET', '/api/question-types');
    expect(alerts()).toContain(en.errors.noAnswer);

    window.dispatchEvent(new Event('online'));
    await render();
    await answer('GET', '/api/question-types', { questionTypes });

    expect(button(editorTexts.editor.add)).toBeTruthy();
  });

  it('loads both the quiz and the question types with one retry after an outage', async () => {
    await open('/quizzes/q1');
    await loseConnection('GET', QUIZ);
    await loseConnection('GET', '/api/question-types');

    await press(en.errors.retry);
    await answer('GET', QUIZ, quiz(7, capitals));
    await answer('GET', '/api/question-types', { questionTypes });

    expect(alerts()).toBe('');
    expect(button(editorTexts.editor.add)).toBeTruthy();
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
    expect(page.querySelector('#question-text')).toBeNull();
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
    await editFirst();
    await press(editorTexts.editor.add);
    expect(status()).toBe(filled(editorTexts.editor.oneAtATime, { number: 1 }));
  });
});

describe('When the login ends while a quiz is edited', () => {
  const bar = () => page.querySelector('footer')!.textContent!;
  const links = () => [...page.querySelectorAll<HTMLAnchorElement>('a[href^="/api/login"]')];
  const refused = (method: string, url: string) =>
    answer(method, url, { code: 'login_required' }, 401);

  it('keeps what was written, offers a login in a new tab, and saves afterwards', async () => {
    await start(capitals);
    await editFirst();
    await type('#question-text', 'Vilka är djur?');

    await save();
    await refused('PUT', `${QUESTIONS}/a?version=7`);

    expect(alerts()).toContain(en.errors.login_required);
    expect(links()).toHaveLength(1);
    expect(links()[0].getAttribute('target')).toBe('_blank');
    expect(links()[0].getAttribute('href')).toContain('returnTo=%2Flogin%2Fdone');
    expect(field<HTMLTextAreaElement>('#question-text').value).toBe('Vilka är djur?');

    await save();
    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    expect(sent.request.body.content).toEqual([{ text: 'Vilka är djur?' }]);
    sent.flush(quiz(8, { ...capitals, content: sent.request.body.content }));
    await render();
    expect(links()).toEqual([]);
    expect(status()).toBe(editorTexts.editor.saved);
  });

  it('offers it in the bottom bar after a move', async () => {
    await start(capitals, norway);

    await press(named(editorTexts.editor.moveDownNamed, 1));
    await refused('PUT', `${QUIZ}/question-order?version=7`);

    expect(bar()).toContain(editorTexts.editor.barLoginEnded);
    expect(page.querySelector('footer a[href^="/api/login"]')).not.toBeNull();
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
    await startWith(questionTypes, {
      id: 'p',
      typeId: null,
      content: [],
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
  const choices = () =>
    [...page.querySelectorAll<HTMLLabelElement>('.draft app-timing-choice label')].map((label) =>
      label.textContent!.trim(),
    );
  const choice = (selector: string, value: string) =>
    `${selector} app-timing-choice input[value="${value}"]`;
  const save = () => press(editorTexts.editor.save);
  const edit = (number: number) => press(filled(editorTexts.editor.editNamed, { number }));
  const following = () => filled(editorTexts.editor.quizTiming, { timing: names.speed });

  it('sets the quiz’s choice, which reaches the questions that follow it', async () => {
    await start(capitals, { ...norway, timing: 'limit' } as Stored);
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

  it('says before saving which points change, and begins a new question with 1', async () => {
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

    await addOld();
    expect(field('#question-points').value).toBe('1');
  });

  it('keeps one thing at a time while the quiz’s choice is open', async () => {
    await start(capitals);
    await press(editorTexts.editor.changeTimingNamed);

    const rename = button(en.quizzes.rename);
    expect(rename.getAttribute('aria-disabled')).toBe('true');
    expect(page.textContent).toContain(editorTexts.editor.timingFirst);
    await edit(1);
    expect(page.querySelector('.draft')).toBeNull();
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

  it('lets a question follow the quiz, naming what that is, or choose its own', async () => {
    await start(capitals);
    await edit(1);

    expect(choices()).toEqual([
      filled(editorTexts.editor.timingQuiz, { timing: names.speed }),
      names.speed,
      names.limit,
      names.none,
    ]);
    expect(field(choice('.draft', 'quiz')).checked).toBe(true);
    await check(choice('.draft', 'limit'));
    await save();

    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    expect(sent.request.body).toMatchObject({ timing: 'limit', timeLimitSeconds: 30 });
    sent.flush(quiz(8, { ...capitals, timing: 'limit' }));
    await render();
  });

  it('hides the time limit without one, and keeps what was stored if it was spoiled', async () => {
    await start(capitals);
    await edit(1);
    await type('#question-time', 'x');
    await check(choice('.draft', 'none'));
    expect(page.querySelector('#question-time')).toBeNull();

    // Back again, what was typed and what is wrong with it are still there.
    await check(choice('.draft', 'speed'));
    expect(field('#question-time').value).toBe('x');
    await save();
    expect(described(field('#question-time'))).toBe(en.errors.field.number);

    await check(choice('.draft', 'none'));
    await save();
    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    expect(sent.request.body).toMatchObject({ timing: 'none', timeLimitSeconds: 30 });
    sent.flush(quiz(8, { ...capitals, timing: 'none' }));
    await render();
    expect(status()).toBe(editorTexts.editor.saved);
  });

  it('hides the delay without a time limit, and keeps what was typed', async () => {
    await start(capitals);
    await edit(1);
    await type('#question-reading', '12');
    await check(choice('.draft', 'none'));
    expect(page.querySelector('#question-reading')).toBeNull();

    await check(choice('.draft', 'limit'));
    expect(field('#question-reading').value).toBe('12');

    await check(choice('.draft', 'none'));
    await save();
    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    expect(sent.request.body).toMatchObject({ timing: 'none', readingTimeSeconds: 12 });
    sent.flush(quiz(8, { ...capitals, timing: 'none' }));
    await render();
  });

  it('saves without a time limit although the hidden delay was spoiled', async () => {
    await start(capitals);
    await edit(1);
    await type('#question-reading', 'x');
    await check(choice('.draft', 'none'));
    await save();

    const sent = request('PUT', `${QUESTIONS}/a?version=7`);
    expect(sent.request.body).toMatchObject({ timing: 'none', readingTimeSeconds: 3 });
    sent.flush(quiz(8, { ...capitals, timing: 'none' }));
    await render();
    expect(status()).toBe(editorTexts.editor.saved);
  });

  it('sends 20 seconds for a new question in a quiz without time limits', async () => {
    await open('/quizzes/q1');
    await answer('GET', '/api/question-types', { questionTypes });
    await answer('GET', QUIZ, withTiming(7, 'none'));
    await addOld();
    expect(page.querySelector('#question-time')).toBeNull();
    expect(page.querySelector('#question-reading')).toBeNull();
    expect(choices()[0]).toBe(filled(editorTexts.editor.timingQuiz, { timing: names.none }));
    await type('#question-text', 'Sant?');
    await type('#question-option-a', 'Ja');
    await type('#question-option-b', 'Nej');
    await check('#question-option-a-correct');
    await save();

    const sent = request('POST', `${QUESTIONS}?version=7`);
    expect(sent.request.body).toMatchObject({
      timing: null,
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
    });
    sent.flush(withTiming(8, 'none', { ...capitals, id: sent.request.body.id }));
    await render();
  });
});

describe('A free text question', () => {
  const freeTextType = {
    id: 'c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634',
    name: 'Free text',
    content: [{ block: 'text' }],
    input: { block: 'free-text' },
    scoring: { block: 'text-match' },
  };
  const stored = (accepted: string[]) => ({
    ...capitals,
    typeId: freeTextType.id,
    input: {},
    scoring: { accepted },
  });
  const inputs = () => [...page.querySelectorAll<HTMLInputElement>('[id^=question-accepted-]')];
  const acceptedInputs = () => inputs().filter((each) => each.tagName === 'INPUT');

  it('is saved with the accepted answers, and says that the rest are judged', async () => {
    await startWith([freeTextType]);
    await addOld();
    expect(page.textContent).toContain(editorTexts.editor.acceptedHelp);
    await type('#question-text', 'Capital of Norway?');
    await type('#question-accepted-0', 'Oslo');
    await press(editorTexts.editor.addAccepted);
    await press(editorTexts.editor.addAccepted);
    await type('#question-accepted-2', '  Christiania  ');
    await save();

    // The row that was left empty is not saved.
    const sent = request('POST', `${QUESTIONS}?version=7`);
    expect(sent.request.body).toMatchObject({
      typeId: freeTextType.id,
      input: {},
      scoring: { accepted: ['Oslo', 'Christiania'] },
    });
    sent.flush(
      {
        code: 'validation_failed',
        errors: [{ pointer: '/scoring/accepted/1', code: 'invalid' }],
      },
      { status: 400, statusText: 'Bad Request' },
    );
    await render();
    // The second that was sent is the third row.
    expect(acceptedInputs()[2].getAttribute('aria-invalid')).toBe('true');
    expect(acceptedInputs()[1].getAttribute('aria-invalid')).toBe('false');
  });

  it('can have none, which its summary says', async () => {
    await startWith([freeTextType], stored([]));

    expect(page.textContent).toContain(editorTexts.editor.noneAccepted);
  });

  it('lists its accepted answers, without letters', async () => {
    await startWith([freeTextType], stored(['Oslo']));

    expect(shownAnswers(page.querySelector('.questions')!)).toEqual([
      `Oslo (${editorTexts.editor.correct})`,
    ]);
    expect(page.querySelector('.questions app-answer-mark')).toBeNull();
  });
});
