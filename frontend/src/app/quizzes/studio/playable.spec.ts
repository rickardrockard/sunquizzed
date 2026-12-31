import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answer, close, open, page, render, request, until, filled } from '../../testing/harness';
import texts from '../texts.en.json';
import { chooseFile, listed, mediaFile, uploadOf } from '../../testing/media';

const QUIZ = '/api/quizzes/q1';

const quiz = (playback: string, ...questions: object[]) => ({
  id: 'q1',
  title: 'Songs',
  version: 7,
  updatedAt: '2026-12-30T10:00:00Z',
  timing: 'speed',
  playback,
  questions,
});

const media = (id: string, file: string, kind: string, more: object = {}) => ({
  id,
  blocks: [{ id: `${id}-file`, block: 'media', file, kind, ...more }],
});

const stored = (file: string, kind: string, more: object = {}, extra: object[] = []) => ({
  id: 'one',
  timeLimitSeconds: 30,
  readingTimeSeconds: 3,
  maxPoints: 500,
  design: {
    rows: [
      [{ id: 'a1', blocks: [{ id: 't', block: 'text', text: 'Which song?' }] }],
      [media('a2', file, kind, more)],
      ...(extra.length ? [extra] : []),
      [
        {
          id: 'a3',
          blocks: [
            { id: 'x', block: 'text', text: 'Waterloo' },
            { id: 'y', block: 'text', text: 'Fernando' },
          ],
        },
      ],
    ],
    asks: [{ id: 'k1', do: 'click', blocks: ['x', 'y'], pick: 'one', right: ['x'] }],
  },
});

async function start(playback: string, question: object) {
  await open('/quizzes/q1/studio/one');
  await until(() => request('GET', QUIZ).flush(quiz(playback, question)));
  await answer('GET', '/api/question-types', { questionTypes: [] });
  await until(() =>
    request('GET', '/api/media').flush(
      listed(
        mediaFile('song.m4a', 'waterloo.m4a'),
        mediaFile('clip.mp4', 'clip.mp4', { bytes: 30 * 1024 ** 2 }),
        mediaFile('old.mp3', 'old.mp3'),
      ),
    ),
  );
}

const words = () => page.textContent!.replace(/\s+/g, ' ');
const player = () => page.querySelector<HTMLVideoElement>('app-studio-playable video')!;
const press = async (selector: string, at = 0) => {
  page.querySelectorAll<HTMLButtonElement>(selector)[at].click();
  await render();
};
const inputs = () => [...page.querySelectorAll<HTMLInputElement>('.part .end input')];
const ends = () => inputs().map((input) => input.value);
async function write(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
  await render();
}

/** The browser says how long the file is, and where in it the host is. */
async function at(seconds: number, length?: number) {
  if (length !== undefined) {
    Object.defineProperty(player(), 'duration', { value: length, configurable: true });
    player().dispatchEvent(new Event('durationchange'));
  }
  player().currentTime = seconds;
  player().dispatchEvent(new Event('timeupdate'));
  await render();
}

/** The clue that each part comes with; a sound that comes later itself would be silent first. */
function clueOfEachPart(design: { rows: { blocks: { step?: number; parts?: object[] }[] }[][] }) {
  const block = design.rows[1][0].blocks[0];
  expect(block.step).toBeUndefined();
  return block.parts!.map((part) => (part as { step?: number }).step ?? 1);
}

async function saved() {
  await press('button.save');
  return request('PUT', `${QUIZ}/questions/one?version=7`).request.body;
}

describe('sound and video in the studio', () => {
  let started: number[];

  beforeEach(() => {
    started = [];
    // jsdom plays nothing.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
      this: HTMLMediaElement,
    ) {
      started.push(this.currentTime);
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    close();
  });

  it('chooses parts by listening and by writing, in the order they are to be played', async () => {
    await start('host', stored('song.m4a', 'sound'));
    expect(words()).toContain('The whole file is played.');

    await at(62.53, 180);
    await press('.add-part');
    await at(75);
    await press('.here', 1);
    expect(ends()).toEqual(['1:02.5', '1:15']);

    // A second part, written, and then put first.
    await press('.add-part');
    await write(inputs()[2], '0');
    await write(inputs()[3], '0:10');
    await press('.part .up', 1);
    expect(ends()).toEqual(['0', '0:10', '1:02.5', '1:15']);

    await press('button[aria-label="Part 1: end 0.1 s later"]');
    await press('.playPart');
    expect(started).toEqual([0]);

    const body = await saved();
    expect(body.design.rows[1][0].blocks[0]).toEqual({
      id: 'a2-file',
      block: 'media',
      file: 'song.m4a',
      kind: 'sound',
      parts: [
        { from: 0, to: 10.1 },
        { from: 62.5, to: 75 },
      ],
    });
  });

  // The owner's own idea: a hard part of a song, then an easier one, then the chorus.
  it.each(['before', 'after'])(
    'makes three parts three clues, with clues turned on %s them',
    async (when) => {
      await start('host', stored('song.m4a', 'sound'));
      const clues = () => press('app-studio-clues input');
      await at(20, 180);
      if (when === 'before') {
        await clues();
      }
      await press('.add-part');
      await press('.add-part');
      await press('.add-part');
      if (when === 'after') {
        await clues();
      }

      const { design } = await saved();
      expect(clueOfEachPart(design)).toEqual([1, 2, 3]);
      expect(design.stepPoints).toEqual([350, 150]);
    },
  );

  it('makes clues of parts that are added after clues are turned on after the first', async () => {
    await start('host', stored('song.m4a', 'sound'));
    await at(20, 180);
    await press('.add-part');
    await press('app-studio-clues input');
    await press('.add-part');
    await press('.add-part');

    expect(clueOfEachPart((await saved()).design)).toEqual([1, 2, 3]);
  });

  it('keeps the clues in a row when a part is moved or removed', async () => {
    await start('host', stored('song.m4a', 'sound'));
    await press('app-studio-clues input');
    for (const from of [10, 20, 30]) {
      await at(from, 180);
      await press('.add-part');
    }
    // The last is to be heard first, and the one that was first is taken away from the middle.
    await press('.part .up', 2);
    await press('.part .up', 1);
    expect(ends().filter((_, i) => i % 2 === 0)).toEqual(['0:30', '0:10', '0:20']);
    await press('.part .remove', 0);

    const { design } = await saved();
    expect(design.rows[1][0].blocks[0].parts).toEqual([
      { from: 10, to: 20 },
      { from: 20, to: 30, step: 2 },
    ]);
    expect(design.stepPoints).toHaveLength(1);
  });

  it('keeps the parts as they were saved, and says what is wrong with a time', async () => {
    const parts = [{ from: 3723.25, to: 3730 }];
    await start('host', stored('song.m4a', 'sound', { parts }));
    expect(ends()).toEqual(['62:03.25', '62:10']);

    await write(inputs()[1], '62:03');

    expect(words()).toContain('Write a time as 1:02.5.');
    expect(words()).toContain('Write a start and an end for every part');
  });

  it('lets the time start when it has been played, and follows the parts', async () => {
    await start('host', stored('song.m4a', 'sound', { parts: [{ from: 0, to: 10 }] }));
    const box = page.querySelector<HTMLInputElement>('.after-playing input')!;
    expect(box.checked).toBe(false);

    box.click();
    await render();
    await at(20, 60);
    await press('.add-part');

    // 10 and 10 s, the silence between them and a second more.
    expect(words()).toContain('when it has been played (22 s)');
    expect((await saved()).readingTimeSeconds).toBe(22);
  });

  it('says what a phone can give away and fetch, where the quiz plays on phones', async () => {
    await start('players', stored('clip.mp4', 'video', { parts: [{ from: 0, to: 10 }] }));

    expect(words()).toContain('The players’ phones get the whole file.');
    expect(words()).toContain('each phone that plays the video fetches 30 MB');
    expect(words()).not.toContain('MP3 may start');
  });

  it('warns of an MP3, and says nothing of phones when the big screen plays', async () => {
    await start('host', stored('old.mp3', 'sound', { parts: [{ from: 0, to: 10 }] }));

    expect(words()).toContain('An MP3 may start a little wrong');
    expect(words()).not.toContain('phones get the whole file');
  });

  const picked = () =>
    page.querySelector<HTMLInputElement>('app-studio-playable input[type=file]')!;
  const film = (megabytes: number, name: string, type: string) =>
    new File([new Uint8Array(megabytes * 1024 ** 2)], name, { type });

  it('refuses a video that is too large before sending it, naming the limit', async () => {
    await start('host', stored('song.m4a', 'sound'));
    await chooseFile(picked(), film(51, 'film.mov', 'video/quicktime'));

    await until(() =>
      expect(words()).toContain(
        filled(texts.editor.media.tooLarge, { size: '51 MB', limit: '50 MB' }),
      ),
    );
  });

  it('names a proxy when a file over 20 MB breaks off without an answer', async () => {
    await start('host', stored('song.m4a', 'sound'));
    await chooseFile(picked(), film(21, 'film.mp4', 'video/mp4'));
    await until(() => uploadOf('film.mp4').error(new ProgressEvent('error')));
    await render();

    expect(words()).toContain(texts.editor.media.brokenOff);
  });

  it('offers the way to the files when the space is full', async () => {
    await start('host', stored('song.m4a', 'sound'));
    await chooseFile(picked(), film(1, 'film.mp4', 'video/mp4'));
    await until(() =>
      uploadOf('film.mp4').flush({ code: 'storage_full' }, { status: 409, statusText: 'Conflict' }),
    );
    await render();

    expect(page.querySelector('a[href="/files"][target=_blank]')).not.toBeNull();
  });

  it('uploads another file, and forgets the parts of the one before', async () => {
    await start('host', stored('song.m4a', 'sound', { parts: [{ from: 0, to: 10 }] }));

    await chooseFile(
      page.querySelector<HTMLInputElement>('app-studio-playable input[type=file]')!,
      new File(['x'], 'new.mp4', { type: 'video/mp4' }),
    );
    await until(() =>
      uploadOf('new.mp4').flush(mediaFile('next.mp4', 'new.mp4'), {
        status: 201,
        statusText: 'Created',
      }),
    );
    await until(() => request('GET', '/api/media').flush(listed()));

    expect(player().classList).not.toContain('sound');
    expect(page.querySelectorAll('.part')).toHaveLength(0);
  });

  it('offers no fourth sound or video', async () => {
    const more = [media('b', 'song.m4a', 'sound'), media('c', 'song.m4a', 'sound')];
    await start('host', stored('song.m4a', 'sound', {}, more));

    await press('app-block-menu .add');

    const offered = [...page.querySelectorAll('[role=menuitem] strong')].map((each) =>
      each.textContent!.trim(),
    );
    expect(offered).toContain('Picture');
    expect(offered).not.toContain('Sound or video');
  });
});
