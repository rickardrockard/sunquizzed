import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { close, open, page, render, request, until } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { GameState } from '../game-state';
import { Design } from './design';

const PIN = '482913';

const design: Design = {
  rows: [
    [{ id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'When was it?' }] }],
    [{ id: 'a2', blocks: [{ id: 's', block: 'scale', min: 1900, max: 2000 }] }],
    [
      {
        id: 'a3',
        blocks: [
          { id: 'b1', block: 'text', text: 'Moon landing' },
          { id: 'b2', block: 'text', text: 'Berlin Wall' },
        ],
      },
    ],
  ],
  asks: [{ id: 'k1', do: 'place', blocks: ['b1', 'b2'], on: 's', rule: 'near' }],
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
  await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
}

const words = () => page.textContent!.replace(/\s+/g, ' ');
const sendButton = () => page.querySelector<HTMLButtonElement>('.bar .button.big')!;
async function arrow() {
  page
    .querySelector('app-scale-line .held .thing')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  await render();
}

describe('a scale in a game', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useFakeSockets();
    revision = 0;
  });
  afterEach(() => close());

  it('keeps what is placed as a draft, and says how much is missing', async () => {
    await playing();
    // What is placed is shown by the scale alone.
    expect(page.querySelectorAll('.dc')).toHaveLength(0);
    expect(sendButton().getAttribute('aria-disabled')).toBe('true');

    await arrow();

    expect(sendButton().textContent).toContain('1 of 2');
    let sent: unknown;
    await until(() => {
      const drafts = request('PUT', `/api/games/${PIN}/draft`);
      sent = drafts.request.body.answer;
      drafts.flush(null, { status: 204, statusText: 'No Content' });
    });
    expect(sent).toEqual({ k1: { b1: 1950 } });
  });

  it('shows what was placed once time has run out, with points where the server says', async () => {
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: { b1: 1967 } },
      solution: { k1: { b1: 1969, b2: 1989 } },
      result: {
        share: 0.45,
        points: 90,
        right: 1,
        wrong: 0,
        missed: 1,
        shares: { k1: { b1: 0.9 } },
      },
    });
    await until(() => expect(page.querySelector('app-scale-line')).not.toBeNull());

    expect(words()).toContain('Right: 1969 You: 1967 2 off +90');
    expect(words()).toContain('Right: 1989 Missed');
  });

  it('gives each thing the points of the clue at which it was answered', async () => {
    // As after a reload: all of it comes from the server, whose question is at its last clue.
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: { b1: 1967 } },
      solution: { k1: { b1: 1969, b2: 1989 } },
      result: {
        share: 0.45,
        points: 225,
        right: 1,
        wrong: 0,
        missed: 1,
        maxPoints: 250,
        shares: { k1: { b1: 0.9 } },
      },
    });
    await until(() => expect(page.querySelector('app-scale-line')).not.toBeNull());

    expect(words()).toContain('2 off +225');
  });

  it('leaves the points out while the server does not say them', async () => {
    await playing({
      state: 'QUESTION_CLOSED',
      answer: { k1: { b1: 1967 } },
      solution: { k1: { b1: 1969, b2: 1989 } },
      result: { share: 0.45, points: 90, right: 1, wrong: 0, missed: 1 },
    });
    await until(() => expect(page.querySelector('app-scale-line')).not.toBeNull());

    expect(page.querySelector('app-scale-line')!.textContent).not.toContain('+');
  });

  it('shows everyone’s marks on the big screen once closed', async () => {
    await playing(
      {
        state: 'QUESTION_CLOSED',
        solution: { k1: { b1: 1969, b2: 1989 } },
        answers: {
          received: 1,
          expected: 2,
          given: { k1: [{ answer: { b1: 1967, b2: 1989 }, nickname: 'Åsa', share: 1 }] },
        },
      } as Partial<GameState>,
      'host',
    );
    await until(() => expect(page.querySelector('app-scale-board .row')).not.toBeNull());

    expect(page.querySelectorAll('app-scale-board .dot')).toHaveLength(2);
    expect(words()).toContain('1 of 1 had it all right');
  });
});
