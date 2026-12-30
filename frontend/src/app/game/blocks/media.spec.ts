import { vi } from 'vitest';
import en from '../../../../public/i18n/en.json';
import { close, open, page, render } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { beingRead, question } from '../../testing/questions';
import { GameState, LiveQuestion } from '../game-state';

const PIN = '482913';

/** A question with a file after its text. */
function withFile(
  file: string,
  playback: LiveQuestion['playback'] = 'host',
  from: LiveQuestion = question(),
): LiveQuestion {
  const media = file.endsWith('.jpg') ? { file, width: 1600, height: 800 } : { file };
  return { ...from, playback, content: [...from.content!, { block: 'media', ...media }] };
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
}

const text = () => page.textContent!.replace(/\s+/g, ' ');
const sound = () => page.querySelector<HTMLAudioElement>('audio, video')!;
/** The words that the player's button shows; the others only keep their room. */
const says = () =>
  page.querySelector('app-media-player button .swap > :not(.unseen)')!.textContent!.trim();
const pressPlayer = async () => {
  page.querySelector<HTMLButtonElement>('app-media-player button')!.click();
  await render();
};

/** What was asked to play, by the file's address; a browser may refuse. */
let played: string[];
let refuses: string | null;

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
  it('has its room from the start, and is not part of the heading', async () => {
    await join('player', { question: withFile('a.jpg') });

    const image = page.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('/media/a.jpg');
    expect(image.getAttribute('width')).toBe('1600');
    expect(image.getAttribute('height')).toBe('800');
    expect(image.alt).toBe(en.media.imageAlt);
    expect(page.querySelector('h1 img')).toBeNull();
    expect(page.querySelector('h1')!.textContent!.trim()).toBe('Capitals?');
  });

  it('says that it is gone, leaves the question to answer, and comes back online', async () => {
    await join('player', { question: withFile('a.jpg') });

    page.querySelector('img')!.dispatchEvent(new Event('error'));
    await render();

    expect(text()).toContain(en.media.imageGone);
    expect(page.querySelectorAll('button.answer').length).toBe(3);

    window.dispatchEvent(new Event('online'));
    await render();

    expect(page.querySelector('img')).not.toBeNull();
    expect(text()).not.toContain(en.media.imageGone);
  });
});

describe('Sound and video on the host’s screen', () => {
  it('starts with the question, pauses, and plays again', async () => {
    await join('host', {
      state: 'QUESTION_READING',
      question: withFile('a.mp3', 'host', beingRead()),
    });

    expect(played).toEqual(['/media/a.mp3']);
    expect(says()).toBe(en.media.pause);

    // The options appear: the same sound goes on.
    await state({ role: 'host', players: [], question: withFile('a.mp3') });
    expect(played.length).toBe(1);

    await pressPlayer();
    expect(says()).toBe(en.media.playSound);
    await pressPlayer();
    sound().dispatchEvent(new Event('ended'));
    sound().dispatchEvent(new Event('pause'));
    await render();

    expect(says()).toBe(en.media.again);
  });

  it('has a clear button when the browser refuses to start by itself', async () => {
    refuses = 'NotAllowedError';
    await join('host', { question: withFile('a.mp4') });

    expect(says()).toBe(en.media.playVideo);
    expect(page.querySelector('app-media-player button')!.classList).toContain('primary');

    refuses = null;
    await pressPlayer();

    expect(played).toEqual(['/media/a.mp4']);
  });

  it('stops at the leaderboard', async () => {
    await join('host', { question: withFile('a.mp3') });
    const audio = sound();

    await state({ role: 'host', state: 'LEADERBOARD', leaderboard: [] });

    expect(audio.getAttribute('src')).toBeNull();
    expect(page.querySelector('audio')).toBeNull();
  });

  it('does not go on into the next question', async () => {
    await join('host', { question: withFile('a.mp3') });
    const first = sound();

    await state({ role: 'host', questionNumber: 2, question: withFile('b.mp3') });

    expect(first.getAttribute('src')).toBeNull();
    expect(page.querySelectorAll('audio').length).toBe(1);
    expect(played).toEqual(['/media/a.mp3', '/media/b.mp3']);
  });

  it('starts nothing when the players’ phones play', async () => {
    await join('host', { question: withFile('a.mp3', 'players') });

    expect(page.querySelector('audio')).toBeNull();
    expect(text()).toContain(en.media.onPhonesSound);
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
    await join('host', { question: withFiles('a.jpg', 'b.mp3', 'c.mp4') });

    expect(played).toEqual(['/media/b.mp3']);
    const paused: string[] = [];
    vi.mocked(HTMLMediaElement.prototype.pause).mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      paused.push(this.getAttribute('src')!);
      this.dispatchEvent(new Event('pause'));
    });

    // The video stands with the picture, above the sound.
    await pressPlayer();

    expect(played).toEqual(['/media/b.mp3', '/media/c.mp4']);
    expect(paused).toEqual(['/media/b.mp3']);
  });

  it('says only once that the players’ phones play', async () => {
    const two = withFiles('a.mp3', 'b.mp3');
    await join('host', { question: { ...two, playback: 'players' } });

    expect(text().split(en.media.onPhonesSound).length).toBe(2);
  });
});

describe('Sound and video on a phone', () => {
  it.each(['host', 'players'] as const)(
    'is fetched only when play is pressed, with playback %s',
    async (playback) => {
      await join('player', { question: withFile('a.mp3', playback) });

      expect(sound().getAttribute('src')).toBeNull();
      expect(sound().preload).toBe('none');
      expect(played).toEqual([]);

      expect(says()).toBe(en.media.playSound);
      await pressPlayer();

      expect(played).toEqual(['/media/a.mp3']);
    },
  );

  it('says that it cannot be played, and tries again when asked', async () => {
    await join('player', { question: withFile('a.mp4') });
    await pressPlayer();

    sound().dispatchEvent(new Event('error'));
    await render();

    expect(text()).toContain(en.media.videoFails);
    expect(says()).toBe(en.media.retry);
    expect(page.querySelectorAll('button.answer').length).toBe(3);

    await pressPlayer();

    expect(played).toEqual(['/media/a.mp4', '/media/a.mp4']);
    expect(text()).not.toContain(en.media.videoFails);
  });

  it('keeps the room of a failure from the start, so that no answer moves', async () => {
    await join('player', { question: withFile('a.mp3') });
    const about = page.querySelector('app-media-player .about')!;
    const before = about.textContent;

    sound().dispatchEvent(new Event('error'));
    await render();

    expect(about.textContent).toBe(before);
    expect(page.querySelector('app-media-player [role=status]')!.textContent!.trim()).toBe(
      en.media.soundFails,
    );
  });
});
