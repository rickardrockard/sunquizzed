import { HttpEventType } from '@angular/common/http';
import { vi } from 'vitest';
import en from '../../../../public/i18n/en.json';
import editorTexts from '../texts.en.json';
import {
  addOld,
  answer,
  button,
  close,
  filled,
  open,
  page,
  press,
  render,
  request,
  type,
} from '../../testing/harness';
import { answerFiles, chooseFile, mediaFile, stubPictures, uploadOf } from '../../testing/media';

const texts = editorTexts.editor;
const media = texts.media;

const choice = {
  input: { block: 'choice', multiple: false },
  scoring: { block: 'choice-match' },
};
const PLAIN = { id: 'plain', name: 'Plain', content: [{ block: 'text' }], ...choice };
const WITH_FILE = {
  id: 'with-file',
  name: 'With a file',
  content: [{ block: 'text' }, { block: 'media' }],
  ...choice,
};

const QUIZ = '/api/quizzes/q1';
const quiz = (version: number, ...questions: object[]) => ({
  id: 'q1',
  title: 'Flags',
  version,
  updatedAt: '2026-12-29T10:00:00Z',
  timing: 'speed',
  playback: 'host',
  questions,
});

const stored = {
  id: 'a',
  typeId: 'with-file',
  content: [{ text: 'Whose flag?' }, { file: 'old.jpg', width: 4, height: 3 }],
  timeLimitSeconds: 20,
  readingTimeSeconds: 7,
  maxPoints: 1000,
  input: {
    options: [
      { id: 'a', text: 'Norway' },
      { id: 'b', text: 'Sweden' },
    ],
  },
  scoring: { correct: ['a'] },
};

async function start(...questions: object[]): Promise<void> {
  stubPictures();
  await open('/quizzes/q1');
  await answer('GET', '/api/question-types', { questionTypes: [PLAIN, WITH_FILE] });
  await answer('GET', QUIZ, quiz(7, ...questions));
}

async function choose(typeId: string): Promise<void> {
  const select = page.querySelector<HTMLSelectElement>('#question-type')!;
  select.value = typeId;
  select.dispatchEvent(new Event('change'));
  await render();
}

async function newMediaQuestion(): Promise<void> {
  await start();
  await addOld();
  await choose('with-file');
  await answerFiles();
  await type('#question-text', 'Whose flag?');
  await type('#question-option-a', 'Norway');
  await type('#question-option-b', 'Sweden');
  page.querySelector<HTMLInputElement>('.draft input[type="radio"]')!.click();
  await render();
}

const picker = () => page.querySelector<HTMLInputElement>('#question-2-file-input')!;
const photo = () => new File(['photo'], 'flag.heic', { type: 'image/heic' });
const reading = () => page.querySelector<HTMLInputElement>('#question-reading')!.value;
const shown = () => page.querySelector('.draft app-media-preview img')?.getAttribute('src');

describe('a question with a file', () => {
  // The test browser has no dialogs.
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });
  afterEach(() => close());

  it('suggests more time to read, but keeps what the host chose', async () => {
    await start();
    await addOld();
    expect(reading()).toBe('3');

    await choose('with-file');
    await answerFiles();
    expect(reading()).toBe('5');
    await choose('plain');
    expect(reading()).toBe('3');

    await type('#question-reading', '9');
    await choose('with-file');
    await answerFiles();
    expect(reading()).toBe('9');
  });

  it('uploads a picture, shows how far it is, and saves the question with it', async () => {
    await newMediaQuestion();
    await chooseFile(picker(), photo());
    const upload = uploadOf('flag.heic');
    upload.event({ type: HttpEventType.UploadProgress, loaded: 40, total: 100 });
    await render();
    expect(page.textContent).toContain(filled(media.percent, { percent: 40 }));

    // Saved now, the question would be without its file.
    await press(texts.save);
    expect(page.textContent).toContain(media.wait);

    upload.flush(mediaFile('new.jpg', 'flag.heic'), { status: 201, statusText: 'Created' });
    await render();
    expect(shown()).toBe('/media/new.jpg');

    await press(texts.save);
    const save = request('POST', `${QUIZ}/questions?version=7`);
    expect(save.request.body.content).toEqual([{ text: 'Whose flag?' }, { file: 'new.jpg' }]);
    save.flush(quiz(8, { ...stored, content: save.request.body.content }));
    await render();
  });

  it('says why a file was refused, and can try again without losing the question', async () => {
    await newMediaQuestion();
    await chooseFile(picker(), photo());
    await answer('POST', '/api/media?name=flag.heic', { code: 'storage_full' }, 507);
    expect(page.textContent).toContain(media.spaceFull);
    expect(page.querySelector<HTMLTextAreaElement>('#question-text')!.value).toBe('Whose flag?');

    await press(en.errors.retry);
    await answer('POST', '/api/media?name=flag.heic', null, 413);
    expect(page.textContent).toContain(media.tooLargeForProxy);

    await press(en.errors.retry);
    await answer('POST', '/api/media?name=flag.heic', mediaFile('new.jpg', 'flag.heic'), 201);
    expect(shown()).toBe('/media/new.jpg');
  });

  it('sends the file again by itself while the server takes no more at once', async () => {
    await newMediaQuestion();
    const url = '/api/media?name=flag.heic';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await chooseFile(picker(), photo());
      for (let refused = 0; refused < 5; refused++) {
        await answer('POST', url, { code: 'too_many_uploads' }, 429);
        expect(page.textContent).not.toContain(editorTexts.errors.too_many_uploads);
        await vi.advanceTimersByTimeAsync(5000);
      }
      // Then the host is told, and can try again.
      await answer('POST', url, { code: 'too_many_uploads' }, 429);
      expect(page.textContent).toContain(editorTexts.errors.too_many_uploads);
    } finally {
      vi.useRealTimers();
    }
    await press(en.errors.retry);
    await answer('POST', url, mediaFile('new.jpg', 'flag.heic'), 201);
    expect(shown()).toBe('/media/new.jpg');
  });

  it('says what to do when the server has a limit', async () => {
    await newMediaQuestion();
    await chooseFile(picker(), photo());
    const url = '/api/media?name=flag.heic';
    await answer('POST', url, { code: 'own_storage_full' }, 507);
    expect(page.textContent).toContain(editorTexts.errors.own_storage_full);
    expect(page.querySelector('a[href="/files"]')).not.toBeNull();
  });

  it('refuses a video that is too large before sending it, naming the limit', async () => {
    await newMediaQuestion();
    const video = new File([new Uint8Array(51 * 1024 ** 2)], 'film.mov', {
      type: 'video/quicktime',
    });
    await chooseFile(picker(), video);
    expect(page.textContent).toContain(filled(media.tooLarge, { size: '51 MB', limit: '50 MB' }));
  });

  it('names a proxy when a file over 20 MB breaks off without an answer', async () => {
    await newMediaQuestion();
    const video = new File([new Uint8Array(21 * 1024 ** 2)], 'film.mp4', { type: 'video/mp4' });
    await chooseFile(picker(), video);
    request('POST', '/api/media?name=film.mp4').error(new ProgressEvent('error'));
    await render();
    expect(page.textContent).toContain(media.brokenOff);
  });

  it('goes on with the upload when the type changes', async () => {
    await newMediaQuestion();
    await chooseFile(picker(), photo());
    await choose('plain');
    await choose('with-file');
    await answerFiles();
    await answer('POST', '/api/media?name=flag.heic', mediaFile('new.jpg', 'flag.heic'), 201);
    expect(shown()).toBe('/media/new.jpg');
  });

  it('replaces the stored file with one of the host’s own', async () => {
    await start(stored);
    await press('Edit question 1');
    await answerFiles(mediaFile('old.jpg', 'old flag.jpg', { inUse: true }));
    expect(shown()).toBe('/media/old.jpg');
    expect(page.textContent).toContain('old flag.jpg');

    await press(media.choose);
    await answerFiles(mediaFile('other.jpg', 'other flag.jpg'));
    button(filled(media.useNamed, { name: 'other flag.jpg' })).click();
    await render();
    expect(shown()).toBe('/media/other.jpg');

    await press(texts.save);
    const save = request('PUT', `${QUIZ}/questions/a?version=7`);
    expect(save.request.body.content[1]).toEqual({ file: 'other.jpg' });
    save.flush(quiz(8, stored));
    await render();
  });

  it('warns that the file goes with its question', async () => {
    await start(stored);
    await press('Delete question 1');
    expect(page.textContent).toContain(texts.filesGoToo);
  });

  it('saves where sound and video play', async () => {
    await start(stored);
    expect(page.textContent).toContain(
      filled(texts.quizPlayback, { playback: texts.playback.host }),
    );
    await press(texts.changePlaybackNamed);
    page.querySelector<HTMLInputElement>('.changing input[value="players"]')!.click();
    await render();
    await press('Save');
    const patch = request('PATCH', `${QUIZ}?version=7`);
    expect(patch.request.body).toEqual({ playback: 'players' });
    patch.flush({ ...quiz(8, stored), playback: 'players' });
    await render();
    expect(page.textContent).toContain(
      filled(texts.quizPlayback, { playback: texts.playback.players }),
    );
  });
});
