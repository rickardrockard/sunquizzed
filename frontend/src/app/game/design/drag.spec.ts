import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { close, open, page, render, request, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { GameState } from '../game-state';
import { Design } from './design';
import { DRAFT_PAUSE } from './drafts';

const PIN = '482913';

const design: Design = {
  rows: [
    [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Which group?' }] }],
    [
      { id: 'a2', blocks: [{ id: 'h1', block: 'text', text: 'Mammals' }] },
      { id: 'a3', blocks: [{ id: 'h2', block: 'text', text: 'Birds' }] },
    ],
    [
      {
        id: 'a4',
        blocks: [
          { id: 'b1', block: 'text', text: 'Whale' },
          { id: 'b2', block: 'text', text: 'Eagle' },
        ],
      },
    ],
  ],
  asks: [{ id: 'k1', do: 'drag', blocks: ['b1', 'b2'], to: ['a2', 'a3'] }],
};

let revision = 0;

async function playing(next: Partial<GameState> = {}, role: 'player' | 'host' = 'player') {
  localStorage.setItem(`sunquizzed.token.${role}.${PIN}`, 'secret');
  await open(`/${role === 'host' ? 'host' : 'play'}/${PIN}`);
  await accept();
  await send({
    revision: ++revision,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    questionCount: 2,
    question: { design, timing: 'none', maxPoints: 100 },
    role,
    playing: true,
    playerCount: 2,
    me: { nickname: 'Åsa', points: 0, rank: 1 },
    ...next,
  });
  await until(() => expect(page.querySelector('app-drag-board')).not.toBeNull());
}

const words = () => page.textContent!.replace(/\s+/g, ' ');
const sendButton = () => page.querySelector<HTMLButtonElement>('.bar .button.big')!;
const press = async (selector: string) => {
  page.querySelector<HTMLButtonElement>(selector)!.click();
  await render();
};

async function draft() {
  let sent: unknown;
  await until(() => {
    const drafts = request('PUT', `/api/games/${PIN}/draft`);
    sent = drafts.request.body.answer;
    drafts.flush(null, { status: 204, statusText: 'No Content' });
  });
  return sent;
}

describe('dragging in a game', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useFakeSockets();
    revision = 0;
  });
  afterEach(() => close());

  it('shows things and places on the board alone, and keeps what is placed as a draft', async () => {
    await playing();
    expect(page.querySelectorAll('.dc')).toHaveLength(0);
    // Each is shown once: the headings name their groups.
    expect(words().match(/Mammals/g)).toHaveLength(1);
    expect(words().match(/Whale/g)).toHaveLength(1);
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');

    await press('[data-thing="b1"]');
    await press('[data-drop="a2"] .aim');

    expect(sendButton().textContent).toContain('1 of 2');
    expect(await draft()).toEqual({ k1: { b1: 'a2' } });

    // Taken back again, there is nothing left to hand in.
    await press('[data-drop="a2"] [data-thing="b1"]');
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');
    // Drafts are sent a pause apart.
    await new Promise((resolve) => setTimeout(resolve, DRAFT_PAUSE));
    expect(await draft()).toEqual({});
  });

  it('shows where each belonged once closed, with the points', async () => {
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: { b1: 'a3' } },
      solution: { k1: { b1: 'a2', b2: 'a3' } },
      result: {
        share: 0,
        points: 0,
        right: 0,
        wrong: 1,
        missed: 1,
        shares: { k1: { b1: 0 } },
      },
    });

    expect(words()).toContain('Wrong: you put it in Birds');
    expect(words()).toContain('Missed');
  });

  it('gives no thing points where an older result says nothing of them one by one', async () => {
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: { b1: 'a2', b2: 'a3' } },
      solution: { k1: { b1: 'a2', b2: 'a3' } },
      result: { share: 1, points: 100 },
    });

    expect(words()).toContain('Right');
    expect(words()).not.toContain('+0');
  });

  it('gives each thing the points of the clue at which it was answered', async () => {
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: { b1: 'a2' } },
      solution: { k1: { b1: 'a2', b2: 'a3' } },
      result: {
        share: 0.5,
        points: 250,
        right: 1,
        wrong: 0,
        missed: 1,
        maxPoints: 250,
        shares: { k1: { b1: 1 } },
      },
    });

    expect(words()).toContain('+250');
    expect(words()).not.toContain('+100');
  });

  it('takes what is dragged while clues still come', async () => {
    const clued: Design = {
      ...design,
      rows: [
        [
          {
            id: 'a1',
            blocks: [
              ...design.rows[0][0].blocks,
              { id: 'c', block: 'text', step: 2, hidden: true },
            ],
          },
        ],
        ...design.rows.slice(1),
      ],
      stepPoints: [50],
    };
    await playing({
      question: { design: clued, timing: 'none', maxPoints: 100, step: 1 },
    } as Partial<GameState>);
    expect(words()).toContain('Clue 2');

    await press('[data-thing="b1"]');
    await press('[data-drop="a2"] .aim');

    expect(await draft()).toEqual({ k1: { b1: 'a2' } });
  });

  it('shows on the big screen how many put each thing right', async () => {
    await playing(
      {
        state: 'QUESTION_CLOSED',
        solution: { k1: { b1: 'a2', b2: 'a3' } },
        answers: { received: 2, expected: 2, counts: { k1: { b1: 2, b2: 1 } } },
      } as Partial<GameState>,
      'host',
    );

    await until(() => expect(words()).toContain('2 of 2'));
    expect(words()).toContain('1 of 2');
  });
});
