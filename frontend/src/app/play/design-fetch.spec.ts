import { TestBed } from '@angular/core/testing';
import en from '../../../public/i18n/en.json';
import { FETCH_DESIGN_VIEW } from '../game/design/design-slot';
import { button, close, open, page, render } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { question } from '../testing/questions';
import { FETCH_GAME_VIEWS } from './fetch-game-views';

const PIN = '482913';

async function playing(state: object, fetch?: () => Promise<never>): Promise<void> {
  useFakeSockets();
  if (fetch) {
    TestBed.overrideProvider(FETCH_DESIGN_VIEW, { useValue: fetch });
  }
  localStorage.setItem(`sunquizzed.token.player.${PIN}`, 'secret');
  await open(`/play/${PIN}`);
  await accept();
  await send({
    revision: 1,
    questionNumber: 1,
    playing: true,
    playerCount: 1,
    me: { nickname: 'Anna', points: 0, rank: 1 },
    ...state,
  });
  await render();
}

describe('The fetch of the part that shows designs', () => {
  afterEach(() => {
    close();
    localStorage.clear();
  });

  it('is tried again in the lobby when the early one failed', async () => {
    const fetch = vi.fn(() => Promise.reject<never>(new Error('offline')));
    await playing({ state: 'LOBBY' }, fetch);

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('is said to be loading while a question waits for it', async () => {
    const design = { rows: [], asks: [{ id: 'k1', do: 'click', blocks: [], pick: 'one' }] };
    // Never done. Held by no pending task of the test's, or nothing would settle.
    const fetch = () => new Promise<never>(() => undefined);
    await playing(
      { state: 'QUESTION_OPEN', question: { ...question(), design, content: undefined } },
      fetch,
    );

    expect(page.querySelector('app-design-slot [role=status]')!.textContent).toContain(
      en.start.loading,
    );
  });
});

describe('The fetch of the screens of a game', () => {
  afterEach(() => {
    close();
    localStorage.clear();
  });

  const asked = { state: 'QUESTION_OPEN', question: question() };

  it('is said to be loading while a question waits for it', async () => {
    // Never done, and held by no pending task of the test's.
    TestBed.overrideProvider(FETCH_GAME_VIEWS, {
      useValue: () => new Promise<never>(() => undefined),
    });
    await playing(asked);

    expect(page.querySelector('[role=status]:not(:empty)')!.textContent).toContain(
      en.start.loading,
    );
    expect(page.querySelector('button.answer')).toBeNull();
  });

  it('says that it failed, and offers to try again', async () => {
    TestBed.overrideProvider(FETCH_GAME_VIEWS, {
      useValue: () => Promise.reject(new Error('offline')),
    });
    await playing(asked);

    expect(page.textContent).toContain(en.game.partMissing);
    button(en.media.retry);
  });
});
