import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import en from '../../../public/i18n/en.json';
import hostTexts from './texts.en.json';
import sv from '../../../public/i18n/sv.json';
import { GameState, PlayerEntry } from '../game/game-state';
import { SETTLE } from '../game/settle';
import {
  answer,
  button,
  close,
  filled,
  loseConnection,
  open,
  page,
  press,
  render,
} from '../testing/harness';
import { accept, send, socket, useFakeSockets } from '../testing/live-server';
import { beingRead, question, untimed } from '../testing/questions';

/** All the host's English texts: those in the first load, and those that come with the pages. */
const english = {
  ...en,
  host: { ...en.host, ...hostTexts.host },
};
const PIN = '482913';
const REMOVE = `/api/games/${PIN}/players/p2`;

const anna: PlayerEntry = { id: 'p1', nickname: 'Anna', connected: true };
const bo: PlayerEntry = { id: 'p2', nickname: 'Bo', connected: true };
const cy: PlayerEntry = { id: 'p3', nickname: 'Cy', connected: true };

let revision = 0;
async function state(next: Partial<GameState> = {}): Promise<void> {
  const players = next.players ?? [anna, bo, cy];
  await send({
    revision: ++revision,
    role: 'host',
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: question(false, 14_000),
    players,
    playerCount: players.length,
    answers: { received: 0, expected: players.length },
    ...next,
  });
}

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, SETTLE + 50));
  await render();
};

const dialog = () => page.querySelector('dialog');
const rows = () =>
  [...dialog()!.querySelectorAll('li')].map(
    (row) =>
      `${row.querySelector('.nickname')!.textContent}${row.classList.contains('removed') ? ' -' : ''}`,
  );
const heading = () => dialog()!.querySelector('h2')!.textContent!.trim();
const asked = () => dialog()!.querySelector<HTMLButtonElement>('.confirm');
const escape = async () => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  await render();
  return event;
};
/** The cross, and the question that it asks, answered with a pointer. */
async function remove(name: string, text = english): Promise<void> {
  await press(filled(text.host.remove, { name }));
  asked()!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  await render();
}

/** A host with a question open, and the list of players shown. */
async function listed(language = 'en'): Promise<typeof english> {
  localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'host-token');
  await open(`/host/${PIN}`);
  const text = (language === 'sv' ? sv : english) as typeof english;
  if (language === 'sv') {
    const service = TestBed.inject(TranslateService);
    service.setTranslation('sv', sv);
    service.use('sv');
    await render();
  }
  await accept();
  await state();
  await press(text.host.players);
  return text;
}

beforeEach(() => {
  localStorage.clear();
  useFakeSockets();
  revision = 0;
  // jsdom has the element but not its methods.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('The players during a game', () => {
  it.each(['en', 'sv'])('can be seen and removed, with the time left (%s)', async (language) => {
    const text = await listed(language);

    expect(heading()).toBe(filled(text.host.playerCount, { count: 3 }));
    expect(rows()).toEqual(['Anna', 'Bo', 'Cy']);
    expect(dialog()!.textContent).toContain(text.host.removeHint);
    expect(dialog()!.querySelector('[role=timer]')!.getAttribute('aria-label')).toBe(
      filled(text.game.secondsLeft, { count: 14 }),
    );

    await settle();
    await remove('Bo', text);
    await answer('DELETE', REMOVE, null, 204);
    await state({ players: [anna, cy] });

    expect(rows()).toEqual(['Anna', 'Bo -', 'Cy']);
    expect(dialog()!.textContent).toContain(filled(text.host.removedName, { name: 'Bo' }));
    expect(heading()).toBe(filled(text.host.playerCount, { count: 2 }));
  });

  it('takes no press for a moment, which may be the one that opened the list', async () => {
    await listed();

    await press(filled(hostTexts.host.remove, { name: 'Bo' }));

    // close() checks that nothing was sent.
    expect(rows()).toEqual(['Anna', 'Bo', 'Cy']);
  });

  it('keeps every row in its place while players come and go and the game goes on', async () => {
    await listed();
    const dee = { id: 'p4', nickname: 'Dee', connected: true };

    await state({ players: [anna, { ...cy, connected: false }, dee] });
    expect(rows()).toEqual(['Anna', 'Bo -', 'Cy', 'Dee']);
    for (const next of ['QUESTION_CLOSED', 'LEADERBOARD', 'QUESTION_OPEN'] as const) {
      await state({ state: next, players: [anna, cy, dee] });
      expect(rows()).toEqual(['Anna', 'Bo -', 'Cy', 'Dee']);
    }
    await state({ state: 'QUESTION_CLOSED', players: [anna, cy, dee] });

    expect(dialog()!.textContent).toContain(hostTexts.host.screen.closed);
  });

  it('shows that one can answer soon while the next question is read', async () => {
    await listed();

    await state({ state: 'QUESTION_READING', questionNumber: 2, question: beingRead() });

    // Nothing of a closed question, and nothing new to read out.
    expect(dialog()!.querySelector('[role=status]')!.textContent!.trim()).toBe('');
    expect(dialog()!.textContent).toContain(en.game.answersComing);
    expect(dialog()!.querySelector('[role=timer]')!.closest('.unseen')).not.toBeNull();
  });

  it('closes when the game is over', async () => {
    await listed();

    await state({ state: 'FINISHED', question: undefined, leaderboard: [] });

    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(page.querySelector('h1'));
  });

  it('locks the game, and says when that did not work', async () => {
    await listed();

    const lock = () => dialog()!.querySelector<HTMLButtonElement>('button.lock')!;
    lock().click();
    await answer('PUT', `/api/games/${PIN}/lock`, null, 500);

    expect(dialog()!.querySelector('[role=alert]')).not.toBeNull();

    await state({ locked: true });
    expect(lock().querySelector('.names > span:not(.unseen)')!.textContent!.trim()).toBe(
      hostTexts.host.unlock,
    );
  });

  it.each(['en', 'sv'])(
    'does not promise that the removed can join a locked game (%s)',
    async (language) => {
      const text = await listed(language);
      const hint = () => dialog()!.querySelector('.hint > :not(.unseen)')!.textContent!.trim();
      expect(hint()).toBe(text.host.removeHint);

      await state({ locked: true });
      expect(hint()).toBe(text.host.removeHintLocked);
    },
  );

  it('gives the row back, and says so, when a removal fails', async () => {
    await listed();
    await settle();

    await remove('Bo');
    await loseConnection('DELETE', REMOVE);

    expect(rows()).toEqual(['Anna', 'Bo', 'Cy']);
    expect(dialog()!.querySelector('[role=alert]')!.textContent).toContain(en.errors.noAnswer);
  });

  it('says on the page what failed after the list was closed', async () => {
    await listed();
    await settle();
    await remove('Bo');

    await press(en.app.close);
    await loseConnection('DELETE', REMOVE);

    expect(page.querySelector('[role=alert]')!.textContent).toContain(en.errors.noAnswer);
    expect(page.querySelector('[role=alert]')!.textContent).toContain(
      filled(hostTexts.host.removeFailed, { name: 'Bo' }),
    );
    expect(button(hostTexts.host.players)).toBeTruthy();
  });

  it('says that the connection is lost, in the dialog', async () => {
    await listed();

    socket().close();
    await render();

    expect(dialog()!.textContent).toContain(en.game.lost);
    expect(dialog()!.textContent).toContain(en.lobby.lostHost);
  });

  it.each(['en', 'sv'])('asks before a player is removed (%s)', async (language) => {
    const text = await listed(language);
    await settle();

    await press(filled(text.host.remove, { name: 'Bo' }));

    // close() checks that nothing has been sent.
    expect(asked()!.getAttribute('aria-label')).toBe(
      filled(text.host.confirmRemove, { name: 'Bo' }),
    );
    expect(asked()!.textContent).toContain(text.host.removeAsk);
    expect(document.activeElement).toBe(asked());
    expect(rows()).toEqual(['Anna', 'Bo', 'Cy']);
  });

  it('does not take the same cross, or a key at once, for a yes', async () => {
    await listed();
    await settle();
    await press(filled(hostTexts.host.remove, { name: 'Bo' }));

    await press(filled(hostTexts.host.remove, { name: 'Bo' }));
    asked()!.click();
    await render();

    expect(asked()).not.toBeNull();
    await settle();
    asked()!.click();
    await render();
    await answer('DELETE', REMOVE, null, 204);
  });

  it('takes the question away on a press elsewhere, and on Escape without closing', async () => {
    await listed();
    await settle();
    await press(filled(hostTexts.host.remove, { name: 'Bo' }));
    dialog()!.querySelector<HTMLElement>('h2')!.click();
    await render();
    expect(asked()).toBeNull();

    await press(filled(hostTexts.host.remove, { name: 'Bo' }));
    const event = await escape();

    expect(event.defaultPrevented).toBe(true);
    expect(asked()).toBeNull();
    expect(dialog()).not.toBeNull();
    expect(document.activeElement).toBe(button(filled(hostTexts.host.remove, { name: 'Bo' })));
    // With nothing asked, Escape is the dialog’s.
    expect((await escape()).defaultPrevented).toBe(false);
  });

  it('strikes the row through at once, before the new state is there', async () => {
    await listed();
    await settle();

    await remove('Bo');

    expect(rows()).toEqual(['Anna', 'Bo -', 'Cy']);
    await answer('DELETE', REMOVE, null, 204);
    expect(rows()).toEqual(['Anna', 'Bo -', 'Cy']);
  });

  it('says nothing more of a failed removal on the next screen', async () => {
    await listed();
    await settle();
    await remove('Bo');
    await press(en.app.close);
    await loseConnection('DELETE', REMOVE);
    expect(page.querySelector('[role=alert]')).not.toBeNull();

    await state({ state: 'QUESTION_CLOSED' });

    expect(page.querySelector('[role=alert]')).toBeNull();
  });
});

describe('The players during a question without a time limit', () => {
  it('shows no clock, and that answers are waited for', async () => {
    await listed();
    await state({ question: untimed() });

    expect(dialog()!.querySelector('[role=timer]')).toBeNull();
    const waiting = [...dialog()!.querySelectorAll('strong')].find(
      (s) => s.textContent!.trim() === hostTexts.host.waitingShort,
    )!;
    expect(waiting.closest('.unseen')).toBeNull();
  });
});
