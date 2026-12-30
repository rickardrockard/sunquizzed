import en from '../../../../public/i18n/en.json';
import { canEdit } from '../blocks/registry';
import { QuestionType } from '../quiz-api';
import quizTexts from '../texts.en.json';
import {
  answer,
  button,
  addOld,
  close,
  filled,
  http,
  open,
  page,
  press,
  render,
  request,
  type,
} from '../../testing/harness';
import { chooseFile, listed as filesListed, stubPictures, uploadOf } from '../../testing/media';

const texts = quizTexts.types;
const editor = quizTexts.editor;

const MULTIPLE = '5b0e6a41-9d2c-4f6e-b1a7-3c8d2e9f4a10';

function made(id: string, name: string, more: object = {}) {
  return {
    id,
    name,
    own: true,
    hidden: false,
    content: [{ block: 'text' }],
    input: { block: 'choice', multiple: false },
    scoring: { block: 'choice-match' },
    ...more,
  };
}

const builtIn = made(MULTIPLE, 'Multiple choice with media', { own: false });
const NAME = en.questionType[MULTIPLE].name;
const fixed = (...options: string[]) => ({
  input: {
    block: 'choice',
    multiple: false,
    options: options.map((text, i) => ({ id: 'ab'[i], text })),
  },
});
const yesNo = made('yes-no', 'Yes or no', fixed('Yes', 'No'));
const redBlue = made('red-blue', 'Red or blue', { own: false, ...fixed('Red', 'Blue') });
const hidden = made('old', 'Old kind', { hidden: true });
const theirsHidden = made('secret', 'Secret kind', { own: false, hidden: true });

const listed = (...questionTypes: object[]) =>
  answer('GET', '/api/question-types', { questionTypes });

const headings = () => [...page.querySelectorAll('h3')].map((h) => h.textContent?.trim());
const status = () => page.querySelector('.shell .status')?.textContent?.trim();
const dialog = () => page.querySelector('dialog');
const options = () =>
  [...page.querySelectorAll<HTMLOptionElement>('#question-type option')].map((option) =>
    option.textContent!.trim(),
  );

async function check(selector: string): Promise<void> {
  page.querySelector<HTMLInputElement>(selector)!.click();
  await render();
}

async function choose(typeId: string): Promise<void> {
  const select = page.querySelector<HTMLSelectElement>('#question-type')!;
  select.value = typeId;
  select.dispatchEvent(new Event('change'));
  await render();
}

beforeAll(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(close);

describe('The page of question types', () => {
  async function start(...types: object[]): Promise<void> {
    await open('/question-types');
    await listed(...types);
  }

  it('lists types with their parts, and hides only what others have hidden', async () => {
    await start(
      builtIn,
      made('files', 'Three clues', {
        content: [{ block: 'text' }, { block: 'media' }, { block: 'media' }],
      }),
      redBlue,
      hidden,
      theirsHidden,
    );
    expect(headings()).toEqual(['Old kind', 'Three clues', 'Red or blue', NAME]);
    expect(page.textContent).toContain(filled(texts.parts.files, { count: 2 }));
    expect(page.textContent).toContain('Red, Blue');
    expect(page.textContent).not.toContain('Secret kind');
    // Only one's own can be changed.
    expect(() => button(filled(texts.renameNamed, { name: 'Red or blue' }))).toThrow();
    button(filled(texts.showNamed, { name: 'Old kind' }));
  });

  it('lists a type with a design, which has no parts to name', async () => {
    const design = { content: undefined, input: undefined, scoring: undefined, design: {} };
    await start(builtIn, made('layout', 'My layout', design));
    expect(headings()).toEqual(['My layout', 'Multiple choice with media']);
    button(filled(texts.renameNamed, { name: 'My layout' }));
    const listedTypes = [builtIn, made('layout', 'My layout', design)] as unknown as QuestionType[];
    expect(listedTypes.map(canEdit)).toEqual([true, false]);
  });

  it('makes a type, and offers no choice among options: the studio has those', async () => {
    await start(builtIn);
    await press(texts.new);
    expect(page.querySelector('input[type=radio][value=choice]')).toBeNull();
    await type('#type-name', ' My pairs ');
    await check('input[type=radio][value="1"]');
    await check('input[type=radio][value=pairing]');
    await press(texts.form.create);
    const sent = request('POST', '/api/question-types');
    expect(sent.request.body).toEqual({
      name: 'My pairs',
      content: [{ block: 'text' }, { block: 'media' }],
      input: { block: 'pairing' },
    });
    sent.flush(made('pairs', 'My pairs'), { status: 201, statusText: 'Created' });
    await render();
    expect(dialog()).toBeNull();
    expect(headings()).toContain('My pairs');
    expect(status()).toBe(filled(texts.made, { name: 'My pairs' }));
  });

  it('says what a layout made in the studio holds', async () => {
    const block = (id: string, kind = 'text') => ({ id, block: kind });
    await start({
      id: 'layout',
      name: 'Flags',
      own: true,
      hidden: false,
      design: {
        rows: [
          [{ id: 'a1', blocks: [block('b1'), block('b2', 'media')] }],
          [{ id: 'a2', blocks: [block('b3'), block('b4')] }],
        ],
        asks: [{ id: 'k1', do: 'click', blocks: ['b3', 'b4'], pick: 'one' }],
      },
    });
    expect([...page.querySelectorAll('app-type-parts li')].map((li) => li.textContent)).toEqual([
      'text',
      'picture',
      '2 answers',
    ]);
  });

  it('says what to do when no more types can be made', async () => {
    await start(builtIn);
    await press(texts.new);
    await type('#type-name', 'One more');
    await press(texts.form.create);
    await answer('POST', '/api/question-types', { code: 'too_many_question_types' }, 409);
    expect(page.textContent).toContain(quizTexts.errors.too_many_question_types);
    expect(dialog()).not.toBeNull();
  });

  it('says that an equal type exists, under the name it has', async () => {
    await start(builtIn);
    await press(texts.new);
    await type('#type-name', 'My own name');
    await press(texts.form.create);
    await answer('POST', '/api/question-types', builtIn, 200);
    expect(status()).toBe(filled(texts.existed, { name: NAME }));
    expect(headings()).toEqual([NAME]);
  });

  it('keeps the form and says what is missing, or what failed', async () => {
    await start(builtIn);
    await press(texts.new);
    await press(texts.form.create);
    expect(dialog()!.textContent).toContain(en.errors.field.required);
    await type('#type-name', 'Words');
    await check('input[type=radio][value=free-text]');
    await press(texts.form.create);
    await answer('POST', '/api/question-types', { code: 'database_unavailable' }, 503);
    expect(dialog()!.textContent).toContain(en.errors.database_unavailable);
    expect(page.querySelector<HTMLInputElement>('#type-name')!.value).toBe('Words');
  });

  it('renames, hides and shows one’s own', async () => {
    await start(yesNo);
    await press(filled(texts.renameNamed, { name: 'Yes or no' }));
    await type('#name-yes-no', 'x'.repeat(61));
    await press(en.quizzes.save);
    expect(page.textContent).toContain(filled(en.errors.field.too_long, { max: 60 }));
    await type('#name-yes-no', 'Ja or no');
    await press(en.quizzes.save);
    const renaming = request('PATCH', '/api/question-types/yes-no');
    expect(renaming.request.body).toEqual({ name: 'Ja or no' });
    renaming.flush({ ...yesNo, name: 'Ja or no' });
    await render();
    expect(headings()).toEqual(['Ja or no']);

    await press(filled(texts.hideNamed, { name: 'Ja or no' }));
    await answer('PATCH', '/api/question-types/yes-no', { ...yesNo, hidden: true });
    expect(page.textContent).toContain(texts.hidden);
    await press(filled(texts.showNamed, { name: 'Yes or no' }));
    await answer('PATCH', '/api/question-types/yes-no', { code: 'question_type_not_found' }, 404);
    expect(page.textContent).toContain(en.errors.question_type_not_found);
  });

  it('asks a guest to log in', async () => {
    await open('/question-types');
    await answer('GET', '/api/question-types', { code: 'login_required' }, 401);
    expect(page.querySelector('app-login-prompt')).not.toBeNull();
  });
});

describe('Question types in the editor', () => {
  const quiz = (version: number, ...questions: object[]) => ({
    id: 'q1',
    title: 'Flags',
    version,
    updatedAt: '2026-12-29T10:00:00Z',
    timing: 'speed',
    playback: 'host',
    questions,
  });

  async function start(types: object[], ...questions: object[]): Promise<void> {
    await open('/quizzes/q1');
    await listed(...types);
    await answer('GET', '/api/quizzes/q1', quiz(7, ...questions));
  }

  it('groups the types, and offers a hidden one only to the question that has it', async () => {
    const stored = {
      id: 'a',
      typeId: 'old',
      content: [{ text: 'Old?' }],
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 1000,
      input: {
        options: [
          { id: 'a', text: 'One' },
          { id: 'b', text: 'Two' },
        ],
      },
      scoring: { correct: ['a'] },
    };
    await start([builtIn, redBlue, yesNo, hidden, theirsHidden], stored);
    await addOld();
    expect(options()).toEqual([NAME, 'Yes or no', 'Red or blue']);
    expect([...page.querySelectorAll('optgroup')].map((group) => group.label)).toEqual([
      texts.builtIn,
      texts.yours,
      texts.others,
    ]);
    await press(editor.cancel);
    await press(filled(editor.editNamed, { number: 1 }));
    expect(options()).toContain(filled(texts.hiddenName, { name: 'Old kind' }));
    // Still there to change back to.
    await choose('yes-no');
    expect(options()).toContain(filled(texts.hiddenName, { name: 'Old kind' }));
  });

  it('shows the fixed options of each type, not those typed for another', async () => {
    await start([builtIn, yesNo, redBlue]);
    await addOld();
    await choose('yes-no');
    await check('#question-option-a-correct');
    await choose('red-blue');
    const labels = () =>
      [...page.querySelectorAll('app-choice-editor label.check')].map((label) =>
        label.textContent!.trim(),
      );
    expect(labels()).toEqual(['Red', 'Blue']);
    await choose('yes-no');
    expect(labels()).toEqual(['Yes', 'No']);
  });

  it('makes a type without losing the question, and chooses it', async () => {
    await start([builtIn]);
    await addOld();
    await type('#question-text', 'Is it so?');
    await type('#question-option-a', 'Perhaps');
    await press(texts.new);
    await type('#type-name', 'Yes or no');
    await press(texts.form.create);
    await answer('POST', '/api/question-types', yesNo, 201);
    expect(dialog()).toBeNull();
    expect(page.querySelector<HTMLSelectElement>('#question-type')!.value).toBe('yes-no');
    expect(page.querySelector<HTMLTextAreaElement>('#question-text')!.value).toBe('Is it so?');
    expect(status()).toBe(filled(texts.madeChosen, { name: 'Yes or no' }));
    // What was written for the other type is there on the way back.
    await choose(MULTIPLE);
    expect(page.querySelector<HTMLInputElement>('#question-option-a')!.value).toBe('Perhaps');
  });

  it('takes several files, each in its own place', async () => {
    stubPictures();
    const two = made('two', 'Two pictures', {
      content: [{ block: 'text' }, { block: 'media' }, { block: 'media' }],
    });
    await start([two]);
    await addOld();
    // Each file of the question asks for the host's files.
    for (const sent of http.match('/api/media')) {
      sent.flush(filesListed());
    }
    await render();
    expect(page.textContent).toContain(filled(editor.media.labelPart, { number: 2 }));

    await chooseFile(
      page.querySelector<HTMLInputElement>('#question-3-file-input')!,
      new File(['x'], 'b.png', { type: 'image/png' }),
    );
    const places = () => [...page.querySelectorAll('app-media-content')];
    expect(places()[0].querySelector('progress')).toBeNull();
    expect(places()[1].querySelector('progress')).not.toBeNull();
    uploadOf('b.png').event({ type: 0 });
    await type('#question-text', 'Which?');
    await type('#question-option-a', 'One');
    await type('#question-option-b', 'Two');
    await check('#question-option-a-correct');
    // Not saved while either is on its way.
    await press(editor.save);
    expect(status()).toBe(editor.media.wait);
  });
});

describe('A new type that the server refuses', () => {
  async function refused(pointer: string): Promise<void> {
    await open('/question-types');
    await listed(builtIn);
    await press(texts.new);
    await type('#type-name', 'Mine');
    await press(texts.form.create);
    const errors = [{ pointer, code: 'invalid' }];
    await answer('POST', '/api/question-types', { code: 'validation_failed', errors }, 400);
  }

  it('asks for a reload when what was refused is no field', async () => {
    await refused('/newSetting');
    expect(page.textContent).toContain(en.errors.reload);
  });
});
