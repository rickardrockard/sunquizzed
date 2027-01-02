import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import en from '../../../../public/i18n/en.json';
import { Design } from '../../game/design/design';
import { DesignView } from '../../game/design/design-view';
import { MapData } from '../../map/map-data';
import { MapView } from '../../map/map-view';
import {
  answer,
  button,
  close,
  comesWith,
  filled,
  fixture,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  until,
} from '../../testing/harness';
import { chooseFile, listed, mediaFile, stubPictures, uploadOf } from '../../testing/media';
import texts from '../texts.en.json';
import { CLOSES_AFTER } from './preview';
import { UNDO_FOR } from './studio-page';

const studio = texts.studio;

const TRUE_FALSE = '7c1e5a90-3b64-4d2f-9e18-a05d6f2b8c31';
const trueFalse = {
  id: TRUE_FALSE,
  name: 'True or false',
  own: false,
  hidden: false,
  design: {
    rows: [
      [{ id: 'a1', blocks: [{ id: 'b1', block: 'text' }] }],
      [{ id: 'a2', blocks: [{ id: 'b2', block: 'media' }] }],
      [
        {
          id: 'a3',
          blocks: [
            { id: 'b3', block: 'text', text: 'True' },
            { id: 'b4', block: 'text', text: 'False' },
          ],
        },
      ],
    ],
    asks: [{ id: 'k1', do: 'click', blocks: ['b3', 'b4'], pick: 'one' }],
  },
};
const stored = {
  id: 'one',
  timeLimitSeconds: 30,
  readingTimeSeconds: 3,
  maxPoints: 500,
  design: {
    rows: [
      [{ id: 'a1', blocks: [{ id: 't', block: 'text', text: 'Which?' }] }],
      [
        {
          id: 'a2',
          blocks: [
            { id: 'x', block: 'text', text: 'Oslo' },
            { id: 'y', block: 'text', text: 'Bergen' },
          ],
        },
      ],
    ],
    asks: [{ id: 'k1', do: 'click', blocks: ['x', 'y'], pick: 'one', right: ['x'] }],
  },
};

const quiz = (version: number, ...questions: object[]) => ({
  id: 'q1',
  title: 'Flags',
  version,
  updatedAt: '2026-12-30T10:00:00Z',
  timing: 'speed',
  playback: 'host',
  questions,
});

const QUIZ = '/api/quizzes/q1';
const QUESTIONS = `${QUIZ}/questions`;

async function start(url = 'new', types: object[] = [trueFalse], ...questions: object[]) {
  stubPictures();
  await open(`/quizzes/q1/studio/${url}`);
  await until(() => request('GET', QUIZ).flush(quiz(7, ...questions)));
  await answer('GET', '/api/question-types', { questionTypes: types });
}

/** Adds a block from the menu of an area, by default the first. */
async function add(what: string, area = 0) {
  page.querySelectorAll<HTMLButtonElement>('app-block-menu .add')[area].click();
  await render();
  [...page.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]
    .find((item) => item.querySelector('strong')!.textContent!.trim() === what)!
    .click();
  await render();
}

/** The card of a suggestion, by its name. */
async function begin(name: string) {
  const card = [...page.querySelectorAll<HTMLButtonElement>('app-studio-starts button')].find((b) =>
    b.textContent!.includes(name),
  )!;
  card.click();
  await render();
}

const textareas = () => [...page.querySelectorAll<HTMLTextAreaElement>('textarea')];
async function write(index: number, value: string) {
  textareas()[index].value = value;
  textareas()[index].dispatchEvent(new Event('input'));
  await render();
}
const todo = () => page.querySelector('.status-line .todo')!.textContent!.replace(/\s+/g, ' ');
const share = () => page.querySelector<HTMLInputElement>('.share input[role=switch]')!;
const typeName = () => page.querySelector<HTMLInputElement>('#type-name')!;
const views = () =>
  fixture.debugElement
    .queryAll(By.directive(DesignView))
    .map((view) => view.componentInstance as DesignView);
const phone = () => views().find((view) => view.screen() === 'phone')!;
const rightButton = (letter: string) => button(filled(studio.rightNamed, { letter }));
async function markRight(letter: string) {
  rightButton(letter).click();
  await render();
}

async function sentQuestion(method = 'POST', url = `${QUESTIONS}?version=7`) {
  await press(studio.save);
  return request(method, url);
}

/** Answers a save with the quiz that has what was sent. */
async function saved(sent: ReturnType<typeof request>, version = 8) {
  sent.flush(quiz(version, { id: sent.request.body.id ?? 'one', ...sent.request.body }));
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  close();
});

describe('The studio', () => {
  const cards = () =>
    [...page.querySelectorAll('app-studio-starts .card-button')].map((b) =>
      b.querySelector('.name')!.textContent!.trim(),
    );
  const mine = { ...trueFalse, id: 'mine', name: 'Flags of the north', own: true };
  const theirs = { ...trueFalse, id: 'theirs', name: 'Rivers', own: false };

  it('offers the types and an empty question, one’s own first and no hidden ones of others', async () => {
    await start('new', [trueFalse, theirs, mine, { ...theirs, id: 'gone', hidden: true }]);

    expect(cards()).toEqual([
      'Flags of the north',
      en.questionType[TRUE_FALSE].name,
      studio.empty,
      studio.page.section,
      studio.page.instructions,
      'Rivers',
    ]);
    // Only one's own can be renamed and hidden.
    expect(page.querySelectorAll('app-own-type')).toHaveLength(1);
  });

  it('renames a type of one’s own, and says so', async () => {
    await start('new', [trueFalse, mine]);
    await press(filled(texts.types.renameNamed, { name: 'Flags of the north' }));
    const field = page.querySelector<HTMLInputElement>('#name-mine')!;
    expect(document.activeElement).toBe(field);
    field.value = 'Flags';
    field.dispatchEvent(new Event('input'));
    await render();
    await press(en.quizzes.save);
    const sent = request('PATCH', '/api/question-types/mine');
    expect(sent.request.body).toEqual({ name: 'Flags' });
    sent.flush({ ...mine, name: 'Flags' });
    await render();

    expect(cards()[0]).toBe('Flags');
    expect(page.querySelector('app-own-type [role=status]')!.textContent!.trim()).toBe(
      filled(texts.types.renamed, { name: 'Flags' }),
    );
    expect(document.activeElement).toBe(button(filled(texts.types.renameNamed, { name: 'Flags' })));
  });

  it('shows a name the server refuses at the field', async () => {
    await start('new', [mine]);
    await press(filled(texts.types.renameNamed, { name: 'Flags of the north' }));
    await press(en.quizzes.save);
    await answer(
      'PATCH',
      '/api/question-types/mine',
      { code: 'validation_failed', errors: [{ pointer: '/name', code: 'invalid' }] },
      400,
    );

    expect(page.querySelector('app-own-type [role=alert]')!.textContent).toContain(
      en.errors.field.invalid,
    );
  });

  it('hides a type of one’s own, which stays to be shown again', async () => {
    await start('new', [mine]);
    const card = () => page.querySelector<HTMLButtonElement>('.card-button')!;
    await press(filled(texts.types.hideNamed, { name: mine.name }));
    await answer('PATCH', '/api/question-types/mine', { ...mine, hidden: true });

    expect(card().textContent).toContain(texts.types.hidden);
    expect(card().getAttribute('aria-disabled')).toBe('true');
    card().click();
    await render();
    expect(page.querySelector('textarea')).toBeNull();

    await press(filled(texts.types.showNamed, { name: mine.name }));
    await answer('PATCH', '/api/question-types/mine', mine);
    expect(card().getAttribute('aria-disabled')).toBe('false');
  });

  it('deletes a type of one’s own only after asking, and says so', async () => {
    await start('new', [mine, trueFalse]);
    await press(filled(texts.types.deleteNamed, { name: mine.name }));
    expect(page.querySelector('dialog')!.textContent).toContain(texts.types.deleteText);
    await press(en.quizzes.cancel);
    expect(page.querySelector('dialog')).toBeNull();
    expect(cards()).toContain(mine.name);

    await press(filled(texts.types.deleteNamed, { name: mine.name }));
    await press(en.quizzes.confirmDelete);
    await answer('DELETE', '/api/question-types/mine', null, 204);

    expect(cards()).not.toContain(mine.name);
    expect(page.querySelector('app-studio-starts [role=status]')!.textContent!.trim()).toBe(
      filled(texts.types.deleted, { name: mine.name }),
    );
    expect(document.activeElement).toBe(page.querySelector('.card-button'));
  });

  it('keeps a type that could not be deleted, and drops one that is gone already', async () => {
    await start('new', [mine]);
    await press(filled(texts.types.deleteNamed, { name: mine.name }));
    await press(en.quizzes.confirmDelete);
    await loseConnection('DELETE', '/api/question-types/mine');

    expect(cards()).toContain(mine.name);
    expect(page.querySelector('app-own-type [role=alert]')!.textContent).toContain(
      en.errors.noAnswer,
    );

    await press(filled(texts.types.deleteNamed, { name: mine.name }));
    await press(en.quizzes.confirmDelete);
    await answer('DELETE', '/api/question-types/mine', { code: 'question_type_not_found' }, 404);

    expect(cards()).not.toContain(mine.name);
  });

  it('says why a type could not be hidden', async () => {
    await start('new', [mine]);
    await press(filled(texts.types.hideNamed, { name: mine.name }));
    await loseConnection('PATCH', '/api/question-types/mine');

    expect(page.querySelector('app-own-type [role=alert]')!.textContent).toContain(
      en.errors.noAnswer,
    );
  });

  it('makes a true or false question with a picture in five presses and one sentence', async () => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name); // 1
    await write(0, 'Is this the flag of Sweden?');
    page.querySelector<HTMLButtonElement>('.pic')!.click(); // 2
    await render();
    await answer(
      'GET',
      '/api/media',
      listed(mediaFile('flag.jpg', 'flag.jpg', { width: 4, height: 3 })),
    );
    button(filled(texts.editor.media.useNamed, { name: 'flag.jpg' })).click(); // 3
    await render();
    await markRight('A'); // 4
    const sent = await sentQuestion(); // 5

    const { design, ...rest } = sent.request.body;
    expect(rest).toEqual({
      id: expect.any(String),
      timing: null,
      timeLimitSeconds: 20,
      readingTimeSeconds: 5,
      maxPoints: 1000,
    });
    expect(design.rows.map((row: { blocks: object[] }[]) => row[0].blocks)).toEqual([
      [{ id: expect.any(String), block: 'text', text: 'Is this the flag of Sweden?' }],
      [{ id: expect.any(String), block: 'media', file: 'flag.jpg' }],
      [
        { id: expect.any(String), block: 'text', text: 'True' },
        { id: expect.any(String), block: 'text', text: 'False' },
      ],
    ]);
    const answers = design.rows[2][0].blocks.map((block: { id: string }) => block.id);
    expect(design.asks).toEqual([
      { id: expect.any(String), do: 'click', blocks: answers, pick: 'one', right: [answers[0]] },
    ]);
    // An id of its own, not the type's.
    expect(answers).not.toContain('b3');
    await saved(sent);
    expect(page.querySelector('dialog')!.textContent).toContain(studio.saved);
    expect(TestBed.inject(Router).url).toBe('/quizzes/q1/studio/new');
  });

  it('uploads a picture from the device and waits for it before saving', async () => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    await markRight('A');
    page.querySelector<HTMLButtonElement>('.pic')!.click();
    await render();
    await answer('GET', '/api/media', listed());
    await chooseFile(
      page.querySelector<HTMLInputElement>('app-file-picker input[type=file]')!,
      new File(['x'], 'b.png', { type: 'image/png' }),
    );

    expect(todo()).toContain(studio.todo.upload);
    expect(button(studio.save).getAttribute('aria-disabled')).toBe('true');
    uploadOf('b.png').flush({ file: 'new.jpg', name: 'b.png', bytes: 1, width: 4, height: 3 });
    await render();

    expect(page.querySelector('.pic img')!.getAttribute('src')).toBe('/media/new.jpg');
    expect(todo()).toContain(studio.ready);
  });

  it('says what is left to do, and saves nothing until it is done', async () => {
    await start();
    await begin(studio.empty);
    expect(todo()).toContain(studio.todo.area);

    page.querySelector<HTMLInputElement>('[role=switch]')!.click();
    await render();
    expect(todo()).toContain(studio.todo.answers);
    await add(studio.addText);
    await write(0, 'Yes');
    await press(studio.addAnswer);
    await write(1, 'No');
    expect(todo()).toContain(studio.todo.right);
    await press(studio.save);
    // Nothing is sent: `close` checks that no request is left.

    await markRight('A');
    expect(todo()).toContain(studio.ready);
  });

  it('lets players pick several once two are right, unless the host has chosen', async () => {
    await start('new');
    await begin(en.questionType[TRUE_FALSE].name);
    const pressed = (name: string) => button(name).getAttribute('aria-pressed');

    await markRight('A');
    await markRight('B');
    expect(pressed(studio.pickMany)).toBe('true');
    await press(studio.pickOne);
    await markRight('B');
    await markRight('B');
    expect(pressed(studio.pickOne)).toBe('true');
  });

  it('keeps "several" from a type when the first answer is marked', async () => {
    const design = structuredClone(trueFalse.design);
    design.asks[0].pick = 'many';
    await start('new', [{ ...trueFalse, design }]);
    await begin(en.questionType[TRUE_FALSE].name);

    await markRight('A');
    expect(button(studio.pickMany).getAttribute('aria-pressed')).toBe('true');
  });

  it('is not ready after a failed upload, until the box is removed', async () => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    await markRight('A');
    page.querySelector<HTMLButtonElement>('.pic')!.click();
    await render();
    await answer('GET', '/api/media', listed());
    await chooseFile(
      page.querySelector<HTMLInputElement>('app-file-picker input[type=file]')!,
      new File(['x'], 'b.png', { type: 'image/png' }),
    );
    uploadOf('b.png').flush({ code: 'storage_full' }, { status: 409, statusText: 'Conflict' });
    await render();

    expect(todo()).toContain(studio.todo.uploadFailed);
    await press(studio.save);
    // Nothing is sent: `close` checks that no request is left.
    await press(filled(studio.pictureRemove, { number: 2 }));
    expect(todo()).toContain(studio.ready);
  });

  it.each([
    [409, 'storage_full', 'a[href="/files"][target=_blank]'],
    [401, 'login_required', 'a[href^="/api/login"][target=_blank]'],
  ])('offers the way on when an upload fails with %i %s', async (status, code, link) => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    page.querySelector<HTMLButtonElement>('.pic')!.click();
    await render();
    await answer('GET', '/api/media', listed());
    await chooseFile(
      page.querySelector<HTMLInputElement>('app-file-picker input[type=file]')!,
      new File(['x'], 'b.png', { type: 'image/png' }),
    );
    uploadOf('b.png').flush({ code }, { status, statusText: 'Refused' });
    await render();

    expect(page.querySelector(link)).not.toBeNull();
  });

  it('asks before another question drops what was typed during a save', async () => {
    await start('new');
    await begin(en.questionType[TRUE_FALSE].name);
    await markRight('A');
    const sent = await sentQuestion();
    await write(0, 'Typed meanwhile');
    await saved(sent);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);

    await press(studio.another);
    expect(confirm).toHaveBeenCalled();
    expect(textareas()[0].value).toBe('Typed meanwhile');
  });

  it('begins with 1 point in a quiz without a time bonus, and wins it whole', async () => {
    stubPictures();
    await open('/quizzes/q1/studio/new');
    await until(() => request('GET', QUIZ).flush({ ...quiz(7), timing: 'limit' }));
    await answer('GET', '/api/question-types', { questionTypes: [trueFalse] });
    await begin(en.questionType[TRUE_FALSE].name);
    expect(page.querySelector('summary')!.textContent).toContain(texts.editor.pointOne);

    await markRight('A');
    const ask = phone().design().asks[0];
    phone().choose.emit({ [ask.id]: [ask.blocks[0]] });
    await render();
    await press(en.answer.send);
    await new Promise((resolve) => setTimeout(resolve, CLOSES_AFTER + 50));
    await render();
    expect(page.textContent).toContain(studio.preview.awardOne);

    const sent = await sentQuestion();
    expect(sent.request.body.maxPoints).toBe(1);
    await saved(sent);
  });

  it('builds areas under and beside each other, moves them, and undoes a removal', async () => {
    await start('new');
    await begin(en.questionType[TRUE_FALSE].name);
    const rows = () =>
      [...page.querySelectorAll('.rowline')].map((row) => row.querySelectorAll('section').length);
    await write(0, 'Sentence');

    await press(studio.areaBeside);
    expect(rows()).toEqual([1, 1, 2]);
    await press(studio.ownRow);
    expect(rows()).toEqual([1, 1, 1, 1]);
    await press(filled(studio.areaDown, { number: 1 }));
    // The sentence is in the second area now.
    expect(page.querySelector('section')!.querySelector('textarea')).toBeNull();
    await press(filled(studio.areaUp, { number: 2 }));
    expect(textareas()[0].value).toBe('Sentence');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    await press(filled(studio.removeArea, { number: 1 }));
    expect(page.textContent).toContain(studio.areaRemoved);
    await press(studio.undo);
    expect(textareas()[0].value).toBe('Sentence');

    await press(filled(studio.textRemove, { number: 1 }));
    expect(page.querySelector('.toast')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(UNDO_FOR);
    await render();
    expect(page.querySelector('.toast')).toBeNull();
  });

  it('has a live preview that can be answered, and starts over', async () => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    await write(0, 'Live?');
    expect(phone().design().rows[0][0].blocks[0].text).toBe('Live?');
    const ask = phone().design().asks[0];
    const [yes] = ask.blocks;

    // Not yet: nothing is marked as right. The answer stays, but is not sent.
    phone().choose.emit({ [ask.id]: [yes] });
    await render();
    expect(phone().answer()).toEqual({ [ask.id]: [yes] });
    expect(phone().sent()).toBe(false);
    expect(page.textContent).toContain(studio.todo.right);

    await markRight('A');
    phone().choose.emit({ [ask.id]: [yes] });
    await render();
    expect(phone().sent()).toBe(false);
    await press(en.answer.send);
    expect(phone().sent()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, CLOSES_AFTER + 50));
    await render();
    expect(phone().solution()).toEqual({ [ask.id]: [yes] });
    expect(page.textContent).toContain(studio.preview.right);

    await press(studio.preview.again);
    expect(phone().answer()).toBeNull();
    expect(phone().solution()).toBeUndefined();
  });

  it('shares a new layout under a name of what it is, without texts that are not ticked', async () => {
    await start();
    await begin(studio.empty);
    page.querySelector<HTMLInputElement>('[role=switch]')!.click();
    await render();
    await add(studio.addText);
    await write(0, 'Secret one');
    await press(studio.addAnswer);
    await write(1, 'Secret two');
    await markRight('A');

    expect(share().checked).toBe(true);
    expect(typeName().value).toBe('2 answers');
    const ticks = [...page.querySelectorAll<HTMLInputElement>('.share fieldset input')];
    expect(ticks.map((tick) => tick.checked)).toEqual([false, false]);
    ticks[1].click();
    await render();

    const sent = await sentQuestion();
    await saved(sent);
    const made = request('POST', '/api/question-types');
    const { name, design } = made.request.body;
    expect(name).toBe('2 answers');
    expect(design.rows[0][0].blocks).toEqual([
      { id: expect.any(String), block: 'text' },
      { id: expect.any(String), block: 'text', text: 'Secret two' },
    ]);
    expect(design.asks[0].right).toBeUndefined();
    made.flush(
      { id: 'new', name, own: true, hidden: false, design },
      { status: 201, statusText: 'Created' },
    );
    await render();

    expect(page.querySelector('dialog')!.textContent).toContain(filled(texts.types.made, { name }));
    expect(share().checked).toBe(false);
  });

  it('leaves the switch off for a layout that exists, also with another number of answers', async () => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    await write(0, 'Sentence');
    expect(share().checked).toBe(false);
    await press(studio.addAnswer);
    await write(3, 'Maybe');
    await markRight('A');
    expect(share().checked).toBe(false);

    // The picture box was left empty: still the same layout.
    const sent = await sentQuestion();
    await saved(sent);
  });

  it('saves a written question without any listed answer: the host judges all', async () => {
    const written = {
      ...stored,
      design: {
        rows: [
          [{ id: 'a1', blocks: [{ id: 't', block: 'text', text: 'What do you think?' }] }],
          [{ id: 'a2', blocks: [{ id: 'f', block: 'field' }] }],
        ],
        asks: [{ id: 'k1', do: 'type', blocks: ['f'], right: { texts: ['Yes'] } }],
      },
    };
    await start('one', [trueFalse], written);
    // The lists to write from, which the field's settings offer.
    await until(() => request('GET', '/api/info').flush({ mapVersion: 'v1' }));
    await answer('GET', '/api/map/v1/countries.json', []);
    await answer('GET', '/api/map/v1/regions.json', []);
    const texts = () => textareas().findIndex((area) => area.classList.contains('texts'));
    await write(texts(), '');

    expect(todo()).toContain(studio.ready);
    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    expect(sent.request.body.design.asks[0].right).toEqual({ texts: [] });
    await saved(sent);
  });

  it('says what the delay is, and nothing of what was to come later', async () => {
    await start('one', [trueFalse], stored);

    expect(page.textContent).toContain(texts.editor.readingTimeHelp);
    expect(page.textContent).not.toContain('Later in the studio');
  });

  it('does not bring a deleted type back by saving a question that was made from it', async () => {
    // No type has the question's layout any more.
    await start('one', [], stored);
    expect(share().checked).toBe(false);
    await write(1, 'Lillehammer');
    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    await saved(sent);

    // A type that was made would be asked for now, and the harness refuses what is left.
    expect(page.querySelector('dialog')!.textContent).toContain(studio.saved);
  });

  it('says that only the type was not saved when sharing fails', async () => {
    await start('one', [trueFalse], stored);
    expect(share().checked).toBe(false);
    share().click();
    await render();
    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    await saved(sent);
    await answer('POST', '/api/question-types', { code: 'too_many_question_types' }, 409);

    const dialog = page.querySelector('dialog')!.textContent!;
    expect(dialog).toContain(studio.saved);
    expect(dialog).toContain(studio.typeNotSaved);
    expect(dialog).toContain(texts.errors.too_many_question_types);
  });

  it('opens a saved question, changes it, and asks before leaving with changes', async () => {
    await start('one', [trueFalse], stored);
    expect(textareas().map((area) => area.value)).toEqual(['Which?', 'Oslo', 'Bergen']);
    expect(rightButton('A').getAttribute('aria-pressed')).toBe('true');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const router = TestBed.inject(Router);

    await write(1, 'Lillehammer');
    await router.navigateByUrl('/quizzes/q1');
    expect(confirm).toHaveBeenCalledWith(texts.editor.leave);
    expect(router.url).toBe('/quizzes/q1/studio/one');

    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    expect(sent.request.body.design.rows[1][0].blocks[0]).toEqual({
      id: 'x',
      block: 'text',
      text: 'Lillehammer',
    });
    expect(sent.request.body.design.asks[0].id).toBe('k1');
    await saved(sent);
    confirm.mockClear();
    await press(studio.keepChanging);
    confirm.mockReturnValue(true);
    await write(1, 'Again');
    await router.navigateByUrl('/quizzes/q1');
    await until(() => request('GET', QUIZ).flush(quiz(8, stored)));
    expect(router.url).toBe('/quizzes/q1');
  });

  it('keeps what was written when the quiz has changed, and saves it on the latest', async () => {
    await start('one', [trueFalse], stored);
    await write(1, 'Lillehammer');
    (await sentQuestion('PUT', `${QUESTIONS}/one?version=7`)).flush(
      { code: 'quiz_changed' },
      { status: 409, statusText: 'Conflict' },
    );
    await render();
    expect(page.textContent).toContain(en.errors.quiz_changed);

    await press(en.quiz.loadLatest);
    await answer('GET', QUIZ, quiz(9, stored));

    expect(textareas()[1].value).toBe('Lillehammer');
    await saved(await sentQuestion('PUT', `${QUESTIONS}/one?version=9`), 10);
  });

  it('keeps what was written when the login has ended, and offers to log in', async () => {
    await start('one', [trueFalse], stored);
    await write(1, 'Lillehammer');
    (await sentQuestion('PUT', `${QUESTIONS}/one?version=7`)).flush(
      { code: 'login_required' },
      { status: 401, statusText: 'Unauthorized' },
    );
    await render();

    expect(page.textContent).toContain(en.errors.login_required);
    expect(page.querySelector('a[target=_blank][href^="/api/login"]')).not.toBeNull();
    expect(textareas()[1].value).toBe('Lillehammer');
  });

  it('does not add a new question twice after a lost answer', async () => {
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    await markRight('A');
    const sent = await sentQuestion();
    const body = sent.request.body;
    sent.error(new ProgressEvent('error'));
    await render();

    await press(en.quiz.loadLatest);
    await answer('GET', QUIZ, quiz(8, body));
    expect(page.textContent).toContain(texts.editor.alreadySaved);
    const again = await sentQuestion('PUT', `${QUESTIONS}/${body.id}?version=8`);
    await saved(again, 9);
  });

  it('says so when the question cannot be fetched or is not there', async () => {
    await open('/quizzes/q1/studio/gone');
    await until(() => request('GET', QUIZ).flush(quiz(7)));
    await answer('GET', '/api/question-types', { questionTypes: [] });
    expect(page.textContent).toContain(studio.missing);

    await TestBed.inject(Router).navigateByUrl('/quizzes/q2/studio/new');
  });

  it('can be tried again when the server gave no answer', async () => {
    await open('/quizzes/q1/studio/new');
    await until(() => request('GET', QUIZ).error(new ProgressEvent('error')));
    await loseConnection('GET', '/api/question-types');
    expect(page.textContent).toContain(en.errors.noAnswer);

    await press(en.errors.retry);
    await answer('GET', QUIZ, quiz(7));
    await answer('GET', '/api/question-types', { questionTypes: [] });
    expect(page.textContent).toContain(studio.startWith);
  });
});

const PIN = '6bb34e90-1363-486d-a292-ede9e9421bfa';
const pinType = {
  id: PIN,
  name: 'Pin on the map',
  own: false,
  hidden: false,
  design: {
    rows: [
      [{ id: 'a1', blocks: [{ id: 'b1', block: 'text' }] }],
      [
        {
          id: 'a2',
          blocks: [
            {
              id: 'b2',
              block: 'map',
              view: { west: -180, south: -60, east: 180, north: 80 },
              layers: ['borders'],
            },
          ],
        },
      ],
    ],
    asks: [{ id: 'k1', do: 'pin', blocks: ['b2'] }],
  },
};

const BURKINA = { west: -6, south: 9, east: 3, north: 16 };
const found = { area: 'BF', name: 'Burkina Faso', box: BURKINA, within: null };

/** What the map's files would answer. */
const mapData = {
  load: () => Promise.resolve(),
  loadPlaces: () => Promise.resolve(),
  loadWater: () => Promise.resolve(),
  loadRegionNames: () => Promise.resolve(),
  shape: () => undefined,
  countries: () => [],
  regions: () => [],
  regionNames: () => [],
  places: () => [],
  name: ({ en }: { en: string }) => en,
  areas: () => [{ id: 'BF', name: 'Burkina Faso', box: BURKINA }],
  areaAt: ({ lat, lon }: { lat: number; lon: number }) =>
    lon >= BURKINA.west && lon <= BURKINA.east && lat >= BURKINA.south && lat <= BURKINA.north
      ? { id: 'BF', name: 'Burkina Faso', box: BURKINA }
      : null,
  search: (text: string) => Promise.resolve(text.startsWith('Bur') ? [found] : []),
  nameOf: (id: string) => ({ BF: 'Burkina Faso', ML: 'Mali', CV: 'Cape Verde' })[id] ?? id,
  position: () => null,
  items: () =>
    Promise.resolve([
      { id: 'BF', name: 'Burkina Faso' },
      { id: 'ML', name: 'Mali' },
    ]),
};

const WRITE = 'faddf717-1524-4554-9bb6-dc9a24a08fbd';
const writeType = {
  id: WRITE,
  name: 'Write the answer',
  own: false,
  hidden: false,
  design: {
    rows: [[{ id: 'a1', blocks: [{ id: 'b1', block: 'field' }] }]],
    asks: [{ id: 'k1', do: 'type', blocks: ['b1'] }],
  },
};

const FACTS = {
  BF: { continents: ['africa'], state: true },
  CV: { continents: ['africa'], state: true, island: true },
  ML: { continents: ['africa'], state: true },
};

async function sendsFacts() {
  await until(() => request('GET', '/api/info').flush({ mapVersion: 'v1' }));
  await until(() => request('GET', '/api/map/v1/facts.json').flush(FACTS));
}

async function select(selector: string, value: string) {
  const list = page.querySelector<HTMLSelectElement>(selector)!;
  list.value = value;
  list.dispatchEvent(new Event('change'));
  await render();
}

async function startMap(url = 'new', ...questions: object[]) {
  TestBed.overrideProvider(MapData, { useValue: mapData });
  await start(url, [pinType], ...questions);
}

async function find(text: string) {
  const field = page.querySelector<HTMLInputElement>('.find')!;
  field.value = text;
  field.dispatchEvent(new Event('input'));
  await render();
}

async function choose(name: string) {
  [...page.querySelectorAll<HTMLButtonElement>('.found button')]
    .find((hit) => hit.textContent!.includes(name))!
    .click();
  await render();
}

async function pressMap(lat: number, lon: number) {
  const map = fixture.debugElement.query(By.css('app-studio-map app-map'));
  (map.componentInstance as MapView).pressed.emit({ lat, lon });
  await render();
}

async function input(selector: string, value: string) {
  const field = page.querySelector<HTMLInputElement>(selector)!;
  field.value = value;
  field.dispatchEvent(new Event('input'));
  await render();
}

/** Answers on the preview's phone and waits for it to close the question. */
async function tryPin(lat: number, lon: number) {
  phone().choose.emit({ [phone().design().asks[0].id]: { lat, lon } });
  await render();
  page.querySelector<HTMLButtonElement>('.mob .send')!.click();
  await render();
  await new Promise((resolve) => setTimeout(resolve, CLOSES_AFTER + 50));
  await render();
}

describe('A map in the studio', () => {
  it('has a part for what is right and one for what is marked, and chooses for one at a time', async () => {
    await startMap();
    await begin(texts.questionType[PIN].name);
    const line = () => page.querySelector('.chooser .line')!.textContent!.trim();
    const pressed = (label: string) => button(label).getAttribute('aria-pressed');
    expect(line()).toBe(studio.map.lineCountry);
    expect(pressed(studio.map.rightPick)).toBe('true');

    await press(studio.map.markPick);
    expect(line()).toBe(studio.map.lineMark);
    expect(pressed(studio.map.rightPick)).toBe('false');
    await find('Bur');
    await choose('Burkina Faso');
    expect(page.querySelector('.marks .chip')!.textContent).toContain('Burkina Faso');
    expect(page.querySelector('.answer')).toBeNull();

    await press(studio.map.rightPick);
    await press(studio.map.pressPlace);
    expect(line()).toBe(studio.map.linePlace);
  });

  it('takes no press on the map of a saved question until a part is chosen', async () => {
    const design = structuredClone(pinType.design) as Design;
    design.rows[0][0].blocks[0].text = 'Where?';
    design.asks[0].right = { area: 'BF' };
    await startMap('one', { ...stored, design });
    expect(page.querySelector('.chooser .line')!.textContent).toContain(studio.map.lineIdle);
    await pressMap(30, 10);
    expect(page.querySelector('.answer')!.textContent).toContain('Burkina Faso');

    await press(studio.map.change);
    await pressMap(30, 10);
    expect(page.querySelector('.answer')!.textContent).toContain(studio.map.point);
  });

  it('asks where Burkina Faso is, with a sentence and a search', async () => {
    await startMap();
    await begin(texts.questionType[PIN].name);
    await write(0, 'Where is Burkina Faso?');
    expect(todo()).toContain(studio.todo.pin);
    await find('Bur');
    await choose('Burkina Faso');
    expect(todo()).toContain(studio.ready);
    expect(page.textContent).toContain(studio.map.insideOnly);
    expect(page.querySelector('.answer')!.textContent).toContain(studio.map.country);
    expect(page.querySelector('.find')).toBeNull();

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    const [map] = rows[1][0].blocks;
    expect(map).toEqual({
      id: map.id,
      block: 'map',
      view: { west: -180, south: -60, east: 180, north: 80 },
      layers: ['borders'],
    });
    expect(asks).toEqual([
      { id: expect.any(String), do: 'pin', blocks: [map.id], right: { area: 'BF' } },
    ]);
    await saved(sent);
    // A layout that exists is not made again.
  });

  it('marks a country and asks what it is, without its name for players', async () => {
    await startMap();
    await begin(studio.empty);
    await add(studio.addText);
    await write(0, 'Which country is marked?');
    await add(studio.addMap);
    await find('Bur');
    await choose('Burkina Faso');
    expect(page.querySelector('.marks-say')!.textContent).toContain(studio.map.markSay);

    await press(studio.areaUnder);
    page.querySelectorAll<HTMLInputElement>('app-studio-areas [role=switch]')[1].click();
    await render();
    await add(studio.addText, 1);
    await write(1, 'Burkina Faso');
    await press(studio.addAnswer);
    await write(2, 'Mali');
    await markRight('A');

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    expect(rows[0][0].blocks[1].marks).toEqual([{ area: 'BF' }]);
    expect(asks[0]).toMatchObject({
      do: 'click',
      blocks: rows[1][0].blocks.map((b: { id: string }) => b.id),
    });
    await saved(sent);
    await answer('POST', '/api/question-types', { code: 'too_many_question_types' }, 409);

    // A press on what is marked takes the mark away.
    await press(studio.keepChanging);
    await pressMap(12, -1.5);
    expect(page.querySelector('.marks .chip')).toBeNull();
  });

  it('takes a place with its two distances, and only one when a part of a point is none', async () => {
    await startMap();
    await begin(texts.questionType[PIN].name);
    await write(0, 'Where is it?');
    await press(studio.map.pressPlace);
    await pressMap(42.123456, 23.3);
    expect(page.querySelector<HTMLInputElement>('.full')!.value).toBe('50');
    expect(page.querySelector<HTMLInputElement>('.none')!.value).toBe('1000');
    await input('.place-name', 'Sofia');
    await input('.none', '20');
    expect(todo()).toContain(studio.todo.distances);
    expect(page.querySelector('.none')!.getAttribute('aria-invalid')).toBe('true');

    await input('#points', '1');
    expect(page.querySelector('.none')).toBeNull();
    const sent = await sentQuestion();
    expect(sent.request.body.design.asks[0].right).toEqual({
      lat: 42.1235,
      lon: 23.3,
      name: 'Sofia',
      full: 50,
      none: 50,
    });
    await saved(sent);
  });

  it('lets a pin be tried in the preview: inside counts, outside does not', async () => {
    await startMap();
    await begin(texts.questionType[PIN].name);
    await write(0, 'Where is Burkina Faso?');
    await find('Bur');
    await choose('Burkina Faso');

    await tryPin(12, -1.5);
    expect(page.querySelector('.mob .bottom')!.textContent).toContain(studio.preview.right);
    await press(studio.preview.again);
    await tryPin(12, 4);
    expect(page.querySelector('.mob .bottom')!.textContent).toContain(studio.preview.wrong);
    expect(page.querySelector('.mob .bottom')!.textContent).toContain(studio.preview.pinSea);
  });

  it('gives a part of the points for a pin near a place, rounded down', async () => {
    await startMap();
    await begin(texts.questionType[PIN].name);
    await press(studio.map.pressPlace);
    await pressMap(42, 23);
    await input('.none', '150');

    // 0.9 degrees of latitude is about 100 km: half way from 50 to 150.
    await tryPin(42.9, 23);
    const text = page.querySelector('.mob .bottom')!.textContent!;
    expect(text).toContain(studio.preview.near);
    expect(text).toContain('100 km');
    expect(text).toContain('429');
  });

  it('opens a saved map question and sends it back as it was', async () => {
    const design = structuredClone(pinType.design) as Design;
    design.rows[0][0].blocks[0].text = 'Where?';
    design.rows[1][0].blocks[0].marks = [{ lat: 1, lon: 2, name: 'Here' }];
    design.asks[0].right = { area: 'BF' };
    await startMap('one', { ...stored, design });
    expect(page.querySelector('.answer')!.textContent).toContain('Burkina Faso');

    await write(0, 'Where now?');
    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    expect(sent.request.body.design).toEqual({
      ...design,
      rows: [
        [{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: 'Where now?' }] }],
        design.rows[1],
      ],
    });
    await saved(sent);
  });

  it('names what is right for a pin where the quiz lists its questions', async () => {
    TestBed.overrideProvider(MapData, {
      useValue: { ...mapData, shape: () => ({ sv: 'Burkina Faso', en: 'Burkina Faso' }) },
    });
    const design = structuredClone(pinType.design) as Design;
    design.rows[0][0].blocks[0].text = 'Where?';
    design.asks[0].right = { area: 'BF' };
    await open('/quizzes/q1');
    await until(() => request('GET', QUIZ).flush(quiz(7, { ...stored, design })));

    const listed = page.querySelector('.questions app-question-summary li')!;
    expect(listed.textContent).toContain('Burkina Faso');
    expect(listed.textContent).toContain(texts.editor.correct);
  });

  it('does not open a design that this version cannot show', async () => {
    const design = structuredClone(pinType.design);
    design.asks[0].do = 'drag';
    await startMap('one', { ...stored, design });
    expect(page.textContent).toContain(studio.missing);
  });

  it('asks several things in one question, each a part with its points and minus', async () => {
    TestBed.overrideProvider(MapData, { useValue: mapData });
    await start();
    await begin(en.questionType[TRUE_FALSE].name);
    await write(0, 'Which, and where?');
    await write(1, 'Yes');
    await write(2, 'No');
    await markRight('A');
    await add(studio.addMap, 1);
    const switches = () => [
      ...page.querySelectorAll<HTMLInputElement>('app-studio-areas label > [role=switch]'),
    ];
    switches()[1].click();
    await render();
    expect(switches().map((s) => s.checked)).toEqual([false, true, true]);
    await find('Bur');
    await choose('Burkina Faso');
    expect(page.querySelector('.parts')!.textContent).toContain(
      filled(studio.points.say, { count: 2 }),
    );
    expect(page.querySelector<HTMLInputElement>('#points')!.value).toBe('500');
    await input('#minusWrong', '50');
    share().click();
    await render();

    const sent = await sentQuestion();
    const { asks, minus } = sent.request.body.design;
    expect(asks.map((ask: { do: string }) => ask.do)).toEqual(['pin', 'click']);
    expect(minus).toEqual({ wrong: 50, missed: 0 });
    expect(sent.request.body.maxPoints).toBe(500);
    await saved(sent);
  });

  it('has a menu of blocks that works with the keyboard', async () => {
    await start();
    await begin(studio.empty);
    const button = page.querySelector<HTMLButtonElement>('app-block-menu .add')!;
    button.click();
    await render();
    const items = [...page.querySelectorAll<HTMLElement>('[role=menuitem]')];
    expect(document.activeElement).toBe(items[0]);
    const key = async (name: string) => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true }),
      );
      await render();
    };
    await key('ArrowUp');
    expect(document.activeElement).toBe(items.at(-1));
    await key('Escape');
    expect(page.querySelector('[role=menu]')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
});

describe('Typing and naming in the studio', () => {
  beforeEach(() => TestBed.overrideProvider(MapData, { useValue: mapData }));

  it('names a whole group, with time to fit and a point for each', async () => {
    await start('new', [pinType]);
    await begin(texts.questionType[PIN].name);
    await write(0, 'Name the countries of Africa.');
    const modes = () => [...page.querySelectorAll<HTMLButtonElement>('.mode .seg button')];
    modes()[1].click();
    await render();
    expect(todo()).toContain(studio.todo.marks);

    await select('.set', 'countries:africa');
    await sendsFacts();
    expect(page.textContent).toContain(filled(studio.map.marks, { count: 2 }));
    expect(page.querySelector<HTMLInputElement>('#points')!.value).toBe('500');
    page.querySelector<HTMLInputElement>('.islands input')!.click();
    await render();
    expect(page.textContent).toContain(filled(studio.map.marks, { count: 3 }));
    expect(page.querySelector<HTMLInputElement>('#points')!.value).toBe('300');
    expect(todo()).toContain(studio.ready);
    share().click();
    await render();

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    expect(rows[1][0].blocks[0].set).toEqual({
      what: 'countries',
      of: 'africa',
      islands: true,
      except: [],
    });
    expect(asks).toEqual([{ id: expect.any(String), do: 'name', blocks: [expect.any(String)] }]);
    await saved(sent);
  });

  it('writes the answer with a number that may be near, and tries it', async () => {
    await start('new', [writeType]);
    await begin(texts.questionType[WRITE].name);
    // A field alone is enough: the host judges what is written.
    expect(todo()).toContain(studio.ready);
    await add(studio.addText);
    await write(0, 'How high is it?');
    button(studio.field.number).click();
    await render();
    await input('.value', '2,500');
    await input('.unit', 'm');
    expect(page.querySelector<HTMLInputElement>('.none')!.value).toBe('1000');
    expect(todo()).toContain(studio.ready);

    phone().choose.emit({ [phone().design().asks[0].id]: 2000 });
    await render();
    page.querySelector<HTMLButtonElement>('.mob .send')!.click();
    await render();
    await new Promise((resolve) => setTimeout(resolve, CLOSES_AFTER + 50));
    await render();
    expect(page.querySelector('.mob .banner')!.textContent).toContain(studio.preview.near);
    share().click();
    await render();

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    expect(rows[0][0].blocks[0]).toEqual({
      id: expect.any(String),
      block: 'field',
      number: true,
      unit: 'm',
    });
    expect(asks[0].right).toEqual({ value: 2500, full: 0, none: 1000 });
    await saved(sent);
  });

  it('suggests ten years for a number that may be a year, until the host writes a distance', async () => {
    await start('new', [writeType]);
    await begin(texts.questionType[WRITE].name);
    await write(0, 'Which year?');
    button(studio.field.number).click();
    await render();
    // No type of the host's own is saved along with the question.
    share().click();
    const none = () => page.querySelector<HTMLInputElement>('.none')!.value;
    for (const [value, suggested] of [
      ['999', '500'],
      ['1000', '10'],
      ['2100', '10'],
      ['2101', '1000'],
      ['1974.5', '1000'],
      ['-1974', '1000'],
      ['1,974', '10'],
    ]) {
      await input('.value', value);
      expect(none(), value).toBe(suggested);
    }
    // Never a suggestion that stops the saving: the host may allow more than ten.
    await input('.full', '10');
    expect(none()).toBe('10');
    await input('.full', '15');
    expect(none()).toBe('30');
    expect(todo()).toContain(studio.ready);

    await input('.full', '0');
    await input('.none', '25');
    await input('.value', '1969');
    expect(none()).toBe('25');
    const sent = await sentQuestion();
    expect(sent.request.body.design.asks[0].right).toEqual({ value: 1969, full: 0, none: 25 });
    await saved(sent);
  });

  it('keeps the distances of a year saved with the old suggestion', async () => {
    const right = { value: 1974, full: 0, none: 1000 };
    await start('one', [writeType], {
      id: 'one',
      timeLimitSeconds: 20,
      readingTimeSeconds: 3,
      maxPoints: 300,
      design: {
        rows: [
          [{ id: 'a1', blocks: [{ id: 't1', block: 'text', text: 'Which year?' }] }],
          [{ id: 'a2', blocks: [{ id: 'f1', block: 'field', number: true }] }],
        ],
        asks: [{ id: 'k1', do: 'type', blocks: ['f1'], right }],
      },
    });
    expect(page.querySelector<HTMLInputElement>('.none')!.value).toBe('1000');

    await write(0, 'Which year was it?');
    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    expect(sent.request.body.design.asks[0].right).toEqual(right);
    await saved(sent);
  });

  it('chooses what is right in a list, and keeps it through a save', async () => {
    await start('new', [writeType]);
    await begin(texts.questionType[WRITE].name);
    button(studio.field.list).click();
    await render();
    await input('.find', 'mal');
    await choose('Mali');
    expect(todo()).toContain(studio.ready);
    share().click();
    await render();

    const sent = await sentQuestion();
    expect(sent.request.body.design.asks[0].right).toEqual({ items: ['ML'] });
    await saved(sent);
  });

  it('opens a saved question with several asks and sends it back as it was', async () => {
    const [map] = pinType.design.rows[1][0].blocks;
    const design = {
      rows: [
        [{ id: 'a1', blocks: [{ id: 't', block: 'text', text: 'Where, and how high?' }] }],
        [{ id: 'a2', blocks: [map] }],
        [{ id: 'a3', blocks: [{ id: 'f', block: 'field', number: true }] }],
      ],
      asks: [
        { id: 'k1', do: 'pin', blocks: ['b2'], right: { area: 'BF' } },
        { id: 'k2', do: 'type', blocks: ['f'], right: { value: 7, full: 0, none: 4 } },
      ],
      minus: { wrong: 5, missed: 0 },
    };
    await start('one', [], { ...stored, design });
    expect(todo()).toContain(studio.ready);
    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    expect(sent.request.body.design).toEqual(design);
    await saved(sent);
  });

  it('offers one question of all the flag quizzes', async () => {
    comesWith(
      ['africa', 'europe', 'asia'].map((continent) => ({
        id: `${continent}-flags`,
        title: `Flags of ${continent}`,
        questionCount: 40,
        parts: 40,
      })),
    );
    await start('new', [writeType]);

    const offered = page.querySelector('app-studio-starts')!;
    expect(offered.textContent).toContain(studio.readyMade.flag);
    expect(offered.textContent).not.toContain('Flags of');
    expect(offered.querySelector('app-ready-islands')).toBeNull();
  });

  it('takes a ready-made question as it is', async () => {
    comesWith([
      {
        id: 'africa-countries',
        title: 'Countries of Africa',
        questionCount: 1,
        parts: 54,
        partsWithoutSmallIslands: 48,
      },
    ]);
    await start('new', [writeType]);
    page.querySelector<HTMLInputElement>('app-ready-islands input')!.click();
    await render();
    await press('Countries of Africa');
    await answer('GET', '/api/ready-quizzes/africa-countries?language=en&smallIslands=false', {
      questions: [
        {
          timeLimitSeconds: 600,
          readingTimeSeconds: 5,
          maxPoints: 1,
          design: {
            rows: [
              [{ id: 'a1', blocks: [{ id: 'b1', block: 'text', text: 'Name them.' }] }],
              [
                {
                  id: 'a2',
                  blocks: [
                    {
                      ...pinType.design.rows[1][0].blocks[0],
                      set: { what: 'countries', of: 'africa' },
                    },
                  ],
                },
              ],
            ],
            asks: [{ id: 'k1', do: 'name', blocks: ['b2'] }],
          },
        },
      ],
    });
    await sendsFacts();
    expect(todo()).toContain(studio.ready);
    expect(page.querySelector<HTMLInputElement>('#time')!.value).toBe('600');
    expect(page.querySelector<HTMLInputElement>('#points')!.value).toBe('1');
  });
});

describe('A scale in the studio', () => {
  const SCALE = '7c2a35f5-2903-402c-aaaa-d74e5609bdaf';
  const scaleType = {
    id: SCALE,
    name: 'Place on a scale',
    own: false,
    hidden: false,
    design: {
      rows: [
        [{ id: 'a1', blocks: [{ id: 'b1', block: 'text' }] }],
        [
          {
            id: 'a2',
            blocks: [
              { id: 's', block: 'scale', min: 0, max: 100 },
              { id: 'b2', block: 'text' },
              { id: 'b3', block: 'text' },
              { id: 'b4', block: 'text' },
            ],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'place', blocks: ['b2', 'b3', 'b4'], on: 's', rule: 'near' }],
    },
  };
  const where = () => [...page.querySelectorAll<HTMLInputElement>('input.where')];
  async function type(field: HTMLInputElement, value: string) {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await render();
  }

  it('is among the suggestions, and saves what was written with its values', async () => {
    await start('new', [scaleType]);
    await begin(texts.questionType[SCALE].name);
    await write(0, 'When?');
    await write(1, 'The first one');
    expect(todo()).toContain(studio.todo.values);
    // What is typed stays; in English it is a thousand, and too high for this scale.
    await type(where()[0], '1,000');
    expect(where()[0].value).toBe('1,000');
    expect(todo()).toContain(studio.todo.values);
    await type(where()[0], '10');
    expect(todo()).toContain(studio.ready);
    // The layout is the suggestion's own, so there is nothing to share.
    expect(share().checked).toBe(false);

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    const [scale, thing] = rows[1][0].blocks;
    expect(rows[1][0].blocks).toHaveLength(2);
    expect(scale).toEqual({ id: scale.id, block: 'scale', min: 0, max: 100 });
    expect(asks).toEqual([
      {
        id: expect.any(String),
        do: 'place',
        blocks: [thing.id],
        on: scale.id,
        rule: 'near',
        right: { values: { [thing.id]: 10 }, full: 0, none: 20 },
      },
    ]);
    await saved(sent);
  });

  it('is added from the menu with one thing to fill in, and only once in an area', async () => {
    await start();
    await begin(studio.empty);
    await add(studio.addScale);
    expect(where()).toHaveLength(1);
    expect(page.querySelector('textarea[placeholder="Your answer"]')).not.toBeNull();
    expect(page.querySelector('.area .switch')).toBeNull();
    page.querySelector<HTMLButtonElement>('app-block-menu .add')!.click();
    await render();
    const offered = [...page.querySelectorAll('[role=menuitem] strong')].map((each) =>
      each.textContent!.trim(),
    );
    expect(offered).not.toContain(studio.addScale);

    // Between words the list is in the right order, and no values are written.
    button(studio.scale.words).click();
    await render();
    expect(where()).toHaveLength(0);
    expect(todo()).toContain(studio.todo.things);
  });

  it('has a choice of before Christ beside each year, as a phone has no minus', async () => {
    await start();
    await begin(studio.empty);
    await add(studio.addScale);
    button(studio.scale.years).click();
    await render();
    const boxes = () => [...page.querySelectorAll<HTMLInputElement>('app-year-input input')];
    const eras = () => [...page.querySelectorAll<HTMLSelectElement>('app-year-input select')];
    expect(boxes()).toHaveLength(3);
    // No unit and no growing steps.
    expect(page.querySelector('app-studio-scale')!.textContent).not.toContain(studio.field.unit);
    expect(page.querySelector('app-studio-scale')!.textContent).not.toContain(studio.scale.growing);
    const choose = async (select: HTMLSelectElement, era: string) => {
      select.value = era;
      select.dispatchEvent(new Event('change'));
      await render();
    };

    await type(boxes()[0], '5000');
    await choose(eras()[0], 'bc');
    await type(boxes()[1], '500');
    await type(boxes()[2], '30');
    await choose(eras()[2], 'bc');

    expect(boxes().map((box) => box.value)).toEqual(['5000', '500', '30']);
    expect(eras().map((era) => era.value)).toEqual(['bc', 'ad', 'bc']);
    expect(todo()).toContain(studio.ready);
    const { rows, asks } = (await sentQuestion()).request.body.design;
    const [scale, thing] = rows[0][0].blocks;
    expect(scale).toEqual({ id: scale.id, block: 'scale', min: -5000, max: 500, years: true });
    expect(thing.text).toBe('Your answer');
    expect(asks[0].right.values).toEqual({ [thing.id]: -30 });
  });

  it('takes a value alone in one of the suggested rows, and leaves the others out', async () => {
    await start('new', [scaleType]);
    await begin(texts.questionType[SCALE].name);
    await write(0, 'When?');
    await type(where()[1], '30');

    expect(todo()).toContain(studio.ready);
    // Said in the row that it goes for.
    expect(textareas().map((box) => box.placeholder)).toEqual([
      studio.textHint,
      filled(studio.thingHint, { number: 1 }),
      'Your answer',
      filled(studio.thingHint, { number: 3 }),
    ]);
    // The rows that will be left out are not in the preview, and give no points.
    expect(phone().design().asks[0].blocks).toHaveLength(1);
    expect(page.querySelector<HTMLInputElement>('#points')!.value).toBe('1000');

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    expect(sent.request.body.maxPoints).toBe(1000);
    const [, thing] = rows[1][0].blocks;
    expect(rows[1][0].blocks).toHaveLength(2);
    expect(thing.text).toBe('Your answer');
    expect(asks[0].blocks).toEqual([thing.id]);
    await saved(sent);
  });

  it('takes an erased year, or only before Christ, as nothing written', async () => {
    await start('new', [scaleType]);
    await begin(texts.questionType[SCALE].name);
    await write(0, 'When?');
    button(studio.scale.years).click();
    await render();
    // The first two year inputs are the ends of the scale.
    const box = (row: number) =>
      page.querySelectorAll<HTMLInputElement>('app-year-input input')[row + 1];
    const era = (row: number) =>
      page.querySelectorAll<HTMLSelectElement>('app-year-input select')[row + 1];
    const beforeChrist = async (row: number) => {
      era(row).value = 'bc';
      era(row).dispatchEvent(new Event('change'));
      await render();
    };
    await type(box(1), '30');
    await type(box(2), '5');
    await type(box(2), '');
    await beforeChrist(3);

    expect(todo()).toContain(studio.ready);
    expect([box(2).value, box(3).value, era(3).value]).toEqual(['', '', 'bc']);
    const { rows } = (await sentQuestion()).request.body.design;
    expect(rows[1][0].blocks).toHaveLength(2);
  });

  it('does not say for each right one of a scale with one written row', async () => {
    // The field reads lists from the map's files.
    TestBed.overrideProvider(MapData, { useValue: mapData });
    await start('new', [scaleType]);
    await begin(texts.questionType[SCALE].name);
    await add(studio.addField, 0);
    await type(where()[0], '10');
    [...page.querySelectorAll<HTMLInputElement>('fieldset.scoring input')]
      .find((input) => input.parentElement!.textContent!.trim() === studio.points.how.asks)!
      .click();
    await render();
    const labels = () => page.textContent!.replace(/\s+/g, ' ');
    expect(labels()).toContain(filled(studio.points.ask.place, { area: 2 }));
    expect(labels()).not.toContain(studio.points.perRight);

    await write(1, 'The second');
    await type(where()[1], '20');
    expect(labels()).toContain(studio.points.perRight);
  });

  it('says which of several things has a value and no text', async () => {
    await start('new', [scaleType]);
    await begin(texts.questionType[SCALE].name);
    await write(0, 'When?');
    await write(1, 'The first one');
    await type(where()[0], '10');
    await type(where()[2], '30');

    const message = filled(studio.todo.thingText, { thing: 3, number: 2 });
    expect(todo()).toContain(message);
    // Also on the phone of the preview.
    expect(page.querySelector('app-studio-preview')!.textContent).toContain(message);
  });

  it('shares a scale whose one thing has no text, with the thing to place', async () => {
    await start();
    await begin(studio.empty);
    await add(studio.addScale);
    await type(where()[0], '30');
    expect(share().checked).toBe(true);

    await saved(await sentQuestion());
    const { design } = request('POST', '/api/question-types').request.body;
    const [scale, thing] = design.rows[0][0].blocks;
    expect(scale.block).toBe('scale');
    expect(thing).toEqual({ id: thing.id, block: 'text' });
    expect(design.asks).toEqual([
      { id: expect.any(String), do: 'place', blocks: [thing.id], on: scale.id, rule: 'near' },
    ]);
  });
});

describe('A list of one’s own, and the order of what is marked', () => {
  beforeEach(() => TestBed.overrideProvider(MapData, { useValue: mapData }));

  it('makes a list of its own, found before the regions, and saves what is right in it', async () => {
    await start('new', [writeType]);
    await begin(texts.questionType[WRITE].name);
    button(studio.field.list).click();
    await render();
    const choices = [...page.querySelector<HTMLSelectElement>('select.list')!.options];
    expect(choices.slice(0, 3).map((option) => option.value)).toEqual([
      'countries',
      'places',
      'own',
    ]);
    await select('select.list', 'own');
    await input('.own', 'Red\nGreen\nBlue');
    await input('.find', 'gre');
    await choose('Green');
    expect(todo()).toContain(studio.ready);

    const sent = await sentQuestion();
    const { rows, asks } = sent.request.body.design;
    expect(rows[0][0].blocks[0].list).toEqual(['Red', 'Green', 'Blue']);
    expect(asks[0].right).toEqual({ items: ['Green'] });
    await saved(sent);
  });

  it('lists what is marked by name, not by code', async () => {
    const [map] = pinType.design.rows[1][0].blocks;
    const design = {
      rows: [
        [{ id: 'a1', blocks: [{ id: 't', block: 'text', text: 'Which?' }] }],
        [
          {
            id: 'a2',
            blocks: [{ ...map, marks: [{ area: 'BF' }, { area: 'CV' }, { area: 'ML' }] }],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'name', blocks: ['b2'] }],
    };
    const names: Record<string, string> = { BF: 'Mali', CV: 'Andorra', ML: 'Albania' };
    TestBed.overrideProvider(MapData, {
      useValue: {
        ...mapData,
        areas: () => Object.entries(names).map(([id, name]) => ({ id, name })),
      },
    });
    await start('one', [], { ...stored, design });

    expect([...page.querySelectorAll('.marks .chip')].map((c) => c.textContent!.trim())).toEqual([
      'Albania',
      'Andorra',
      'Mali',
    ]);
  });
});

describe('A stored question with clues', () => {
  it('opens to be changed, and is saved as it was', async () => {
    const [[text], answers] = stored.design.rows;
    const design = {
      ...stored.design,
      rows: [
        [
          {
            ...text,
            blocks: [...text.blocks, { id: 'u', block: 'text', text: 'In the north', step: 2 }],
          },
        ],
        answers,
      ],
      stepPoints: [200],
    };
    await start('one', [trueFalse], { ...stored, design });

    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);

    expect(sent.request.body.design).toEqual(design);
    expect(sent.request.body.maxPoints).toBe(500);
    expect(sent.request.body.timeLimitSeconds).toBe(30);
    await saved(sent);
  });
});

describe('Points of their own in the studio', () => {
  beforeEach(() => TestBed.overrideProvider(MapData, { useValue: mapData }));

  const text = (id: string, words: string) => ({ id, block: 'text', text: words });
  const typed = (id: string, ask: string, right: string) => ({
    area: {
      id: `a-${id}`,
      blocks: [text(`t-${id}`, ask), { id, block: 'field' }],
    },
    ask: { id: `k-${id}`, do: 'type', blocks: [id], right: { texts: [right] } },
  });
  const song = (names: string[], more: object = {}) => {
    const fields = names.map((name, i) => typed(`f${i}`, name, name.toLowerCase()));
    return {
      id: 'one',
      timeLimitSeconds: 30,
      readingTimeSeconds: 3,
      maxPoints: 500,
      design: {
        rows: fields.map(({ area }) => [area]),
        asks: fields.map(({ ask }) => ask),
        ...more,
      },
    };
  };
  const three = () => song(['Artist', 'Title', 'Year']);

  const how = (choice: string) =>
    [...page.querySelectorAll<HTMLInputElement>('fieldset.scoring input')].find(
      (input) => input.parentElement!.textContent!.trim() === choice,
    )!;
  const values = (prefix: string) =>
    [...page.querySelectorAll<HTMLInputElement>(`input[id^="${prefix}"]`)].map(
      ({ value }) => value,
    );
  async function choose(choice: string) {
    how(choice).click();
    await render();
  }
  /** Writes an answer in each field of the preview, sends it and waits for the question to close. */
  async function tryOut(...answers: string[]) {
    const design = phone().design();
    phone().choose.emit(Object.fromEntries(answers.map((text, i) => [design.asks[i].id, text])));
    await render();
    const send = () => page.querySelector<HTMLButtonElement>('.mob .send')!;
    send().click();
    await render();
    // With a part missing, the button asks first, and is not answered by a double press.
    if (answers.length < design.asks.length) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      send().click();
      await render();
    }
    await new Promise((resolve) => setTimeout(resolve, CLOSES_AFTER + 50));
    await render();
    return page.querySelector('.mob .banner')!.textContent!.replace(/\s+/g, ' ');
  }

  it('gives points by how many are right, and keeps them through a save', async () => {
    await start('one', [writeType], three());
    expect(how(studio.points.how.each).checked).toBe(true);
    await input('#minusWrong', '2');
    await choose(studio.points.how.count);
    // What is written for a minus is not dropped without a word.
    expect(page.textContent).toContain(studio.points.noMinus);
    // One field for each number, from what each right one gave.
    expect(values('count-')).toEqual(['500', '1000', '1500']);
    expect(page.querySelector('#points')).toBeNull();
    expect(page.querySelector('#minusWrong')).toBeNull();

    await input('#count-0', '1');
    await input('#count-1', '3');
    expect(values('count-')).toEqual(['1', '3', '5']);
    expect(page.querySelector('summary .soft')!.textContent).toContain('up to 5 points');
    expect(page.querySelector('.mob app-worth')!.textContent).toContain('2 right');
    expect(await tryOut('artist', 'title', 'no')).toContain('3 points');

    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    expect(sent.request.body.design.pointsByCount).toEqual([1, 3, 5]);
    expect(sent.request.body.design.minus).toBeUndefined();
    expect(sent.request.body.design.asks.some((ask: object) => 'points' in ask)).toBe(false);
    expect(sent.request.body.maxPoints).toBe(5);
    await saved(sent);
  });

  it('opens points by number right as they were saved', async () => {
    await start('one', [writeType], {
      ...song(['Artist', 'Title', 'Year'], { pointsByCount: [1, 2, 5] }),
      maxPoints: 5,
    });
    expect(how(studio.points.how.count).checked).toBe(true);
    expect(values('count-')).toEqual(['1', '2', '5']);
  });

  it('says that the points must not fall, and keeps them when parts go and come', async () => {
    await start('one', [writeType], three());
    await choose(studio.points.how.count);
    await input('#count-0', '3');
    await input('#count-1', '2');
    await input('#count-2', '5');
    expect(todo()).toContain(studio.todo.countFalls);
    await input('#count-1', '4');
    expect(todo()).toContain(studio.ready);

    // Down to one part: the choice cannot be had, and that is said before anything is dropped.
    button(filled(studio.removeArea, { number: 3 })).click();
    await render();
    expect(values('count-')).toEqual(['3', '4']);
    button(filled(studio.removeArea, { number: 2 })).click();
    await render();
    expect(how(studio.points.how.count)).toBeUndefined();
    expect(how(studio.points.how.each).checked).toBe(false);
    expect(page.textContent).toContain(studio.points.not.onePart);
    expect(todo()).toContain(studio.todo.pointsChoice);
  });

  it('gives each answer points of its own, named, with minus, and keeps them', async () => {
    await start('one', [writeType], three());
    await choose(studio.points.how.asks);
    expect(values('ask-')).toEqual(['500', '500', '500']);
    const labels = [...page.querySelectorAll('.one-ask label')].map((label) =>
      label.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(labels[1]).toBe('Field, area 2 Title');
    await input('#ask-0', '1');
    await input('#ask-1', '2');
    await input('#ask-2', '4');
    await input('#minusWrong', '1');
    expect(await tryOut('artist', 'title', 'no')).toContain('2 points');

    const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
    const { asks, minus, pointsByCount } = sent.request.body.design;
    expect(asks.map((ask: { points: number }) => ask.points)).toEqual([1, 2, 4]);
    expect(minus).toEqual({ wrong: 1, missed: 0 });
    expect(pointsByCount).toBeUndefined();
    await saved(sent);
  });

  it.each(['asks', 'count'] as const)(
    'saves with a wrong number in the common field, which is hidden (%s)',
    async (choice) => {
      await start('one', [writeType], three());
      await input('#points', '5000');
      await choose(studio.points.how[choice]);
      expect(todo()).toContain(studio.ready);
      await choose(studio.points.how.each);
      expect(page.querySelector<HTMLInputElement>('#points')!.value).toBe('5000');
      await choose(studio.points.how[choice]);

      const sent = await sentQuestion('PUT', `${QUESTIONS}/one?version=7`);
      expect(sent.request.body.maxPoints).toBe(choice === 'asks' ? 1000 : 2000);
      await saved(sent);
    },
  );

  it.each([
    ['for each answer', { points: 3 }, {}],
    ['by number right', {}, { pointsByCount: [1, 5] }],
  ])('leaves a saved group on a map with points %s without asking', async (_, ofAsk, ofDesign) => {
    const [map] = pinType.design.rows[1][0].blocks;
    const design = {
      rows: [
        [
          {
            id: 'a2',
            blocks: [{ ...map, set: { what: 'countries', of: 'africa' } }],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'name', blocks: ['b2'], ...ofAsk }],
      ...ofDesign,
    };
    await start('one', [], { ...stored, maxPoints: 5, design });
    await sendsFacts();
    await render();
    expect(todo()).toContain(studio.ready);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/quizzes/q1');
    await until(() => request('GET', QUIZ).flush(quiz(7, { ...stored, design })));

    expect(confirm).not.toHaveBeenCalled();
    expect(router.url).toBe('/quizzes/q1');
  });

  it('offers neither with one thing to get right, and says why', async () => {
    await start('one', [writeType], song(['Artist']));
    expect(page.querySelector('fieldset.scoring')).toBeNull();
    expect(page.textContent).toContain(studio.points.not.onePart);
  });
});
