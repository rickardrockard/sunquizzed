import { TestBed } from '@angular/core/testing';
import { GameState } from '../game/game-state';
import { close, open, page } from '../testing/harness';
import { accept, send, useFakeSockets } from '../testing/live-server';
import { question } from '../testing/questions';

const PIN = '482913';
const PAIRING = '3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64';

const asked = {
  ...question(),
  typeId: PAIRING,
  input: {
    block: 'pairing',
    left: [
      { id: 'no', text: 'Norway' },
      { id: 'fi', text: 'Finland' },
    ],
    right: [
      { id: 'r1', text: 'Helsinki' },
      { id: 'r2', text: 'Oslo' },
    ],
  },
};

let revision = 0;
async function state(next: Partial<GameState>): Promise<void> {
  await send({
    revision: ++revision,
    role: 'host',
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    question: asked,
    players: [],
    playerCount: 3,
    answers: { received: 1, expected: 3 },
    ...next,
  });
}

const texts = (selector: string) =>
  [...page.querySelectorAll(selector)].map((element) =>
    element.textContent!.replace(/\s+/g, ' ').trim(),
  );

beforeEach(async () => {
  useFakeSockets();
  localStorage.setItem(`sunquizzed.token.host.${PIN}`, 'host-token');
  await open(`/host/${PIN}`);
  await accept();
});

afterEach(() => {
  close();
  localStorage.clear();
  TestBed.resetTestingModule();
});

describe('A pairing question on the big screen', () => {
  it('shows both lists while open, and the right pairs with their counts once closed', async () => {
    await state({});
    expect(texts('app-pairing-board .left li')).toEqual(['Norway', 'Finland']);
    expect(texts('app-pairing-board .right li')).toEqual(['Helsinki', 'Oslo']);

    await state({
      state: 'QUESTION_CLOSED',
      solution: { block: 'pair-match', pairs: { no: 'r2', fi: 'r1' } },
      answers: { received: 3, expected: 3, counts: { no: 2, fi: 0 } },
    });
    expect(texts('app-pairing-board .closed li')).toEqual([
      'Norway goes with Oslo 2 had it right',
      'Finland goes with Helsinki 0 had it right',
    ]);
  });
});
