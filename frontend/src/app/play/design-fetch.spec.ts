import { TestBed } from '@angular/core/testing';
import en from '../../../public/i18n/en.json';
import { FETCH_DESIGN_VIEW } from '../game/design/design-slot';
import { close, open, page, render } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { question } from '../testing/questions';

const PIN = '482913';

async function playing(state: object, fetch: () => Promise<never>): Promise<void> {
  useFakeSockets();
  TestBed.overrideProvider(FETCH_DESIGN_VIEW, { useValue: fetch });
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
