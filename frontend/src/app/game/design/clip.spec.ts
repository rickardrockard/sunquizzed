import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { close, open, page, render, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { GameState } from '../game-state';
import { Design, DesignBlock } from './design';

const PIN = '482913';

const song = (more: Partial<DesignBlock> = {}): DesignBlock => ({
  id: 'm',
  block: 'media',
  kind: 'sound',
  file: 'song.m4a',
  ...more,
});

const design = (media: DesignBlock): Design => ({
  rows: [
    [
      { id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Which song?' }] },
      { id: 'a2', blocks: [media] },
    ],
  ],
  asks: [],
});

const CLUES = [
  { from: 0, to: 10 },
  { step: 2, hidden: true },
];

let revision = 0;
let played: string[];
let refuses: boolean;

async function show(next: Partial<GameState>, role: 'player' | 'host'): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    questionCount: 2,
    role,
    playing: true,
    playerCount: 2,
    me: { nickname: 'Åsa', points: 0, rank: 1 },
    ...next,
  });
}

async function playing(
  media: DesignBlock,
  role: 'player' | 'host',
  question: Record<string, unknown> = {},
  next: Partial<GameState> = {},
): Promise<void> {
  localStorage.setItem(`sunquizzed.token.${role}.${PIN}`, 'secret');
  await open(`/${role === 'host' ? 'host' : 'play'}/${PIN}`);
  await accept();
  await show({ state: 'LOBBY', questionNumber: 0 }, role);
  await show(
    {
      question: { design: design(media), timing: 'none', maxPoints: 100, ...question },
      ...next,
    } as Partial<GameState>,
    role,
  );
  await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
}

const words = () => page.textContent!.replace(/\s+/g, ' ');
/** What each button of the clip says now; all else that it may say is unseen. */
const buttons = () =>
  [...page.querySelectorAll('app-design-clip button')].map((button) =>
    button.querySelector('.swap > :not(.unseen)')!.textContent!.trim(),
  );
const press = async (at = 0) => {
  page.querySelectorAll<HTMLButtonElement>('app-design-clip button')[at].click();
  await render();
};
const audio = () => page.querySelector('audio')!;

describe('sound and video of a design in a game', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useFakeSockets();
    revision = 0;
    played = [];
    refuses = false;
    // jsdom plays nothing.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
      this: HTMLMediaElement,
    ) {
      if (refuses) {
        throw new DOMException('refused', 'NotAllowedError');
      }
      played.push(`${this.getAttribute('src')} at ${this.currentTime}`);
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    await close();
    vi.restoreAllMocks();
  });

  it('fetches nothing on a phone before a press, which plays the parts', async () => {
    await playing(song({ parts: [{ from: 62.5, to: 75 }] }), 'player', { playback: 'players' });
    expect(audio().getAttribute('src')).toBeNull();
    expect(played).toEqual([]);
    expect(buttons()).toEqual(['Play sound']);

    await press();
    expect(played).toEqual(['/media/song.m4a at 62.5']);
    expect(buttons()).toEqual(['Stop']);
    await press();
    expect(buttons()).toEqual(['Play sound']);
  });

  it('says on a phone that parts play on the big screen, while the file is kept back', async () => {
    await playing(song({ file: undefined, parts: [{ from: 0, to: 5 }] }), 'player', {
      playback: 'host',
    });
    expect(words()).toContain('Plays on the big screen');
    expect(page.querySelector('audio')).toBeNull();
  });

  it('plays by itself on the big screen, and at a new clue that clue alone', async () => {
    await playing(song({ parts: CLUES }), 'host', {
      playback: 'host',
      step: 1,
      stepCount: 2,
    });
    await until(() => expect(played).toEqual(['/media/song.m4a at 0']));
    // The clue to come has its button, which plays nothing yet.
    expect(buttons()).toEqual(['Stop', 'Clue 2']);
    await press(1);
    expect(played).toHaveLength(1);

    await show(
      {
        question: {
          design: design(
            song({
              parts: [
                { from: 0, to: 10 },
                { from: 62.5, to: 75, step: 2 },
              ],
            }),
          ),
          timing: 'none',
          maxPoints: 50,
          playback: 'host',
          step: 2,
          stepCount: 2,
        },
      } as Partial<GameState>,
      'host',
    );
    await until(() => expect(played.at(-1)).toBe('/media/song.m4a at 62.5'));
    expect(buttons()).toEqual(['Clue 1', 'Stop']);
    // The earlier one can be heard again.
    await press(0);
    expect(played.at(-1)).toBe('/media/song.m4a at 0');
    expect(buttons()).toEqual(['Stop', 'Clue 2']);
  });

  it('shows the button where the browser will not start by itself', async () => {
    refuses = true;
    await playing(song(), 'host', { playback: 'host' });
    await until(() => expect(buttons()).toEqual(['Play sound']));
    expect(page.querySelector('app-design-clip button')!.classList).toContain('primary');
  });

  it('starts nothing by itself after a reload, until the next clue comes', async () => {
    const question = { playback: 'host', step: 1, stepCount: 2 };
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'secret');
    await open(`/host/${PIN}`);
    await accept();
    // The first that the page hears is a question under way.
    const under = (step: number, parts: DesignBlock['parts']) =>
      show(
        {
          question: {
            ...question,
            step,
            design: design(song({ parts })),
            timing: 'none',
            maxPoints: 100,
          },
        } as Partial<GameState>,
        'host',
      );
    await under(1, CLUES);
    await until(() => expect(buttons()).toEqual(['Clue 1', 'Clue 2']));
    expect(played).toEqual([]);

    await under(2, [
      { from: 0, to: 10 },
      { from: 62.5, to: 75, step: 2 },
    ]);
    await until(() => expect(played).toEqual(['/media/song.m4a at 62.5']));
  });

  it('plays nothing on the big screen when the players do', async () => {
    await playing(song({ kind: 'video', file: 'clip.mp4' }), 'host', { playback: 'players' });
    expect(words()).toContain('Each player plays the video on their own device.');
    expect(page.querySelector('video')).toBeNull();
    expect(played).toEqual([]);
  });
});

describe('sound on the info pages of a game', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useFakeSockets();
    revision = 0;
    played = [];
    // jsdom plays nothing.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async function (
      this: HTMLMediaElement,
    ) {
      played.push(this.getAttribute('src')!);
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    await close();
    vi.restoreAllMocks();
  });

  const pageOf = (number: number, file: string) =>
    show(
      {
        state: 'PAGE',
        questionNumber: 0,
        page: { number, count: 2, playback: 'host', design: design(song({ file })) },
      },
      'host',
    );

  it('starts on each of two pages that follow each other, once', async () => {
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'secret');
    await open(`/host/${PIN}`);
    await accept();
    await show({ state: 'LOBBY', questionNumber: 0 }, 'host');

    await pageOf(1, 'one.m4a');
    await until(() => expect(played).toEqual(['/media/one.m4a']));
    // Someone joins: the same page again.
    await pageOf(1, 'one.m4a');
    await pageOf(2, 'two.m4a');
    await until(() => expect(played).toEqual(['/media/one.m4a', '/media/two.m4a']));
  });

  it('does not start after a reload, but on the page that follows', async () => {
    localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'secret');
    await open(`/host/${PIN}`);
    await accept();

    await pageOf(1, 'one.m4a');
    await until(() => expect(buttons()).toEqual(['Play sound']));
    expect(played).toEqual([]);
    await pageOf(2, 'two.m4a');
    await until(() => expect(played).toEqual(['/media/two.m4a']));
  });
});
