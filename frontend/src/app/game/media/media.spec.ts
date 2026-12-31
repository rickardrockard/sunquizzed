import { vi } from 'vitest';
import en from '../../../../public/i18n/en.json';
import { close, open, page, render, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { beingRead, question } from '../../testing/questions';
import { DesignBlock } from '../design/design';
import { GameState, LiveQuestion } from '../game-state';

const PIN = '482913';

/** A question with a file after its text. */
function withFile(
  file: string,
  playback: LiveQuestion['playback'] = 'host',
  from: LiveQuestion = question(),
): LiveQuestion {
  const [[words, ...beside], ...rows] = from.design.rows;
  const media: DesignBlock = {
    id: `m${words.blocks.length}`,
    block: 'media',
    file,
    ...(file.endsWith('.jpg') ? { width: 1600, height: 800 } : {}),
    ...(file.endsWith('.mp3') ? { kind: 'sound' } : file.endsWith('.mp4') ? { kind: 'video' } : {}),
  };
  const first = { ...words, blocks: [...words.blocks, media] };
  return { ...from, playback, design: { ...from.design, rows: [[first, ...beside], ...rows] } };
}

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({ revision: ++revision, state: 'QUESTION_OPEN', questionNumber: 1, ...next });
}

async function join(role: 'host' | 'player', next: Partial<GameState>): Promise<void> {
  localStorage.setItem(`sunquizzed.token.${role}.${PIN}`, 'token');
  await open(role === 'host' ? `/host/${PIN}` : `/play/${PIN}`);
  await accept();
  await state({
    role,
    playing: true,
    me: { nickname: 'Åsa', points: 0, rank: 1 },
    players: [],
    answers: { received: 0, expected: 1 },
    ...next,
  });
  // The part that shows a design is fetched first.
  await until(() => expect(page.querySelector('.d-words')).not.toBeNull());
}

const text = () => page.textContent!.replace(/\s+/g, ' ');
const sound = () => page.querySelector<HTMLAudioElement>('audio, video')!;
/** The words that the player's button shows; the others only keep their room. */
const says = () =>
  page.querySelector('app-design-clip button .swap > :not(.unseen)')!.textContent!.trim();
const pressPlayer = async (at = 0) => {
  page.querySelectorAll<HTMLButtonElement>('app-design-clip button')[at].click();
  await render();
};

/** What was asked to play, by the file's address; a browser may refuse. */
let played: string[];
let refuses: string | null;

/** The words of the question, as its design shows them. */
const asked = () => page.querySelector('.d-words')?.textContent?.trim();

beforeEach(() => {
  localStorage.clear();
  useFakeSockets();
  revision = 0;
  played = [];
  refuses = null;
  // jsdom plays nothing.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
    this: HTMLMediaElement,
  ) {
    if (refuses) {
      throw new DOMException('refused', refuses);
    }
    played.push(this.getAttribute('src')!);
    this.dispatchEvent(new Event('play'));
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    this.dispatchEvent(new Event('pause'));
  });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});

afterEach(() => {
  close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('A picture in a question', () => {
  it('has its room from the start, beside the words of the question', async () => {
    await join('player', { question: withFile('a.jpg') });

    const image = page.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('/media/a.jpg');
    expect(image.getAttribute('width')).toBe('1600');
    expect(image.getAttribute('height')).toBe('800');
    expect(image.alt).toBe(en.media.imageAlt);
    expect(page.querySelector('h1 img')).toBeNull();
    expect(asked()).toBe('Capitals?');
  });

  it('says that it is gone, leaves the question to answer, and comes back online', async () => {
    await join('player', { question: withFile('a.jpg') });

    page.querySelector('img')!.dispatchEvent(new Event('error'));
    await render();

    expect(text()).toContain(en.media.imageGone);
    expect(page.querySelectorAll('.d-press').length).toBe(3);

    window.dispatchEvent(new Event('online'));
    await render();

    expect(page.querySelector('img')).not.toBeNull();
    expect(text()).not.toContain(en.media.imageGone);
  });
});

/** A big screen that was there before the question: only then does sound start by itself. */
async function hosting(asked: LiveQuestion, at: GameState['state'] = 'QUESTION_OPEN') {
  localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'token');
  await open(`/host/${PIN}`);
  await accept();
  await state({
    role: 'host',
    state: 'LOBBY',
    questionNumber: 0,
    playing: true,
    players: [],
    playerCount: 1,
  });
  await state({
    role: 'host',
    state: at,
    question: asked,
    players: [],
    answers: { received: 0, expected: 1 },
  });
  // The part that shows a design is fetched first.
  await until(() => expect(page.querySelector('.d-words')).not.toBeNull());
}

describe('Sound and video on the host’s screen', () => {
  it('starts with the question, pauses, and plays again', async () => {
    await hosting(withFile('a.mp3', 'host', beingRead()), 'QUESTION_READING');

    await until(() => expect(played).toEqual(['/media/a.mp3']));
    expect(says()).toBe(en.media.pause);

    // The options appear: the same sound goes on.
    await state({ role: 'host', players: [], question: withFile('a.mp3') });
    expect(played.length).toBe(1);

    await pressPlayer();
    expect(says()).toBe(en.media.playSound);
    await pressPlayer();
    sound().dispatchEvent(new Event('ended'));
    await render();

    expect(says()).toBe(en.media.again);
  });

  it('stops at the leaderboard', async () => {
    await hosting(withFile('a.mp3'));
    await until(() => expect(played.length).toBe(1));
    const audio = sound();

    await state({ role: 'host', state: 'LEADERBOARD', leaderboard: [] });

    expect(audio.getAttribute('src')).toBeNull();
    expect(page.querySelector('audio')).toBeNull();
  });

  it('does not go on into the next question', async () => {
    await hosting(withFile('a.mp3'));
    await until(() => expect(played.length).toBe(1));
    const first = sound();

    await state({ role: 'host', questionNumber: 2, question: withFile('b.mp3') });

    await until(() => expect(played).toEqual(['/media/a.mp3', '/media/b.mp3']));
    expect(first.getAttribute('src')).toBeNull();
    expect(page.querySelectorAll('audio').length).toBe(1);
  });
});

describe('Several files in one question', () => {
  /** A question with these files after its text. */
  const withFiles = (...files: string[]) =>
    files.reduce((from, file) => withFile(file, 'host', from), question());

  it('shows every picture, in the order of the question', async () => {
    await join('player', { question: withFiles('a.jpg', 'b.jpg', 'c.jpg') });

    expect([...page.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([
      '/media/a.jpg',
      '/media/b.jpg',
      '/media/c.jpg',
    ]);
  });

  it('starts only the first sound or video, and never plays two at once', async () => {
    await hosting(withFiles('a.jpg', 'b.mp3', 'c.mp4'));

    await until(() => expect(played).toEqual(['/media/b.mp3']));
    const paused: string[] = [];
    vi.mocked(HTMLMediaElement.prototype.pause).mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      paused.push(this.getAttribute('src')!);
      this.dispatchEvent(new Event('pause'));
    });

    await pressPlayer(1);

    expect(played).toEqual(['/media/b.mp3', '/media/c.mp4']);
    expect(paused).toContain('/media/b.mp3');
  });
});

describe('Sound on a phone', () => {
  it('says that it cannot be played, and tries again when asked', async () => {
    await join('player', { question: withFile('a.mp3') });
    await pressPlayer();

    sound().dispatchEvent(new Event('error'));
    await render();

    expect(says()).toBe(en.media.retry);
    expect(page.querySelector('app-design-clip [role=status]')!.textContent!.trim()).toBe(
      en.media.soundFails,
    );
    expect(page.querySelectorAll('.d-press').length).toBe(3);

    await pressPlayer();

    expect(played).toEqual(['/media/a.mp3', '/media/a.mp3']);
    expect(says()).not.toBe(en.media.retry);
  });
});
