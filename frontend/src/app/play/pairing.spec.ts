import en from '../../../public/i18n/en.json';
import { GameState } from '../game/game-state';
import { answer, close, http, open, page, press, render } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { pairingQuestion, rightPairs } from '../testing/questions';

const PIN = '482913';
const ANSWERS = `/api/games/${PIN}/answers`;

const text = () => page.textContent!.replace(/\s+/g, ' ');
const items = () => [...page.querySelectorAll<HTMLButtonElement>('app-pairing-answer button')];
const rows = () => items().map((item) => item.textContent!.trim());

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: pairingQuestion(),
    playing: true,
    playerCount: 3,
    me: { nickname: 'Åsa', points: 0, rank: 1 },
    ...next,
  });
}

async function playing(next: Partial<GameState> = {}): Promise<void> {
  localStorage.setItem(`sunquizzed.token.player.${PIN}`, 'secret');
  await open(`/play/${PIN}`);
  await accept();
  await state(next);
  // The options take no press for a moment after they appear.
  await new Promise((resolve) => setTimeout(resolve, 350));
}

async function pick(row: number): Promise<void> {
  items()[row].click();
  await render();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useFakeSockets();
  revision = 0;
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

describe('Answering a pairing question', () => {
  it('sends the first order as it is, and only when the button is pressed', async () => {
    await playing();
    expect(rows()).toEqual(['Stockholm', 'Copenhagen', 'Oslo']);
    expect(text()).toContain(en.pairing.how);
    http.expectNone(ANSWERS);

    await press(en.answer.send);

    const sent = http.expectOne(ANSWERS);
    expect(sent.request.body).toEqual({
      questionNumber: 1,
      answer: { pairs: { no: 'a', se: 'b', dk: 'c' } },
    });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
    expect(text()).toContain(en.answer.arrived);
    await pick(0);
    await pick(1);
    expect(rows()).toEqual(['Stockholm', 'Copenhagen', 'Oslo']);
  });

  it('swaps two that are pressed in turn, and keeps the order through a reload', async () => {
    await playing();
    await pick(0);
    expect(items()[0].getAttribute('aria-pressed')).toBe('true');
    await pick(2);

    expect(rows()).toEqual(['Oslo', 'Copenhagen', 'Stockholm']);
    expect(items()[2].getAttribute('aria-pressed')).toBe('false');
    http.expectNone(ANSWERS);
    close();

    useFakeSockets();
    await playing();
    expect(rows()).toEqual(['Oslo', 'Copenhagen', 'Stockholm']);

    await press(en.answer.send);
    const sent = http.expectOne(ANSWERS);
    expect(sent.request.body.answer).toEqual({ pairs: { no: 'c', se: 'b', dk: 'a' } });
    sent.flush(null, { status: 204, statusText: 'No Content' });
    await render();
  });

  it('lets go of one that is pressed again, or with Escape', async () => {
    await playing();
    await pick(0);
    await pick(0);
    await pick(1);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await render();
    await pick(2);

    expect(rows()).toEqual(['Stockholm', 'Copenhagen', 'Oslo']);
    expect(items()[2].getAttribute('aria-pressed')).toBe('true');
  });

  it('swaps with the nearest row when let go between rows or close by, not far away', async () => {
    await playing();
    // There is no layout here: rows 50 high with 8 between them, the list 300 wide.
    const boxed = (element: Element, top: number, height: number) =>
      (element.getBoundingClientRect = () => new DOMRect(0, top, 300, height));
    boxed(page.querySelector('app-pairing-answer ul')!, 0, 166);
    page.querySelectorAll('app-pairing-answer li').forEach((row, at) => boxed(row, at * 58, 50));
    const pointer = (type: string, y: number) =>
      items()[0].dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX: 200, clientY: y, bubbles: true }), {
          pointerId: 1,
        }),
      );
    const drag = async (to: number) => {
      pointer('pointerdown', 25);
      pointer('pointermove', to);
      await render();
      const marked = [...page.querySelectorAll('app-pairing-answer li')].findIndex((row) =>
        row.classList.contains('target'),
      );
      pointer('pointerup', to);
      await render();
      return marked;
    };

    // Between the first row and the second, nearer the second.
    expect(await drag(55)).toBe(1);
    expect(rows()).toEqual(['Copenhagen', 'Stockholm', 'Oslo']);
    // Just below the last row.
    expect(await drag(190)).toBe(2);
    expect(rows()).toEqual(['Oslo', 'Stockholm', 'Copenhagen']);
    expect(await drag(400)).toBe(-1);
    expect(rows()).toEqual(['Oslo', 'Stockholm', 'Copenhagen']);
  });

  it('shows the right pairs afterwards, and what the player had where that was wrong', async () => {
    await playing();
    await press(en.answer.send);
    await answer('POST', ANSWERS, null, 204);
    await state({
      state: 'QUESTION_CLOSED',
      answer: { pairs: { no: 'c', se: 'b', dk: 'a' } },
      solution: rightPairs,
      result: { share: 0, points: 0 },
    });

    const pairs = [...page.querySelectorAll('app-pairing-correct li')].map((pair) =>
      pair.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(pairs).toEqual([
      `Norway ${en.board.goesWith} Oslo ${en.pairing.hit}`,
      `Sweden ${en.board.goesWith} Stockholm You had: Copenhagen`,
      `Denmark ${en.board.goesWith} Copenhagen You had: Stockholm`,
    ]);
  });
});
