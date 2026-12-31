import { TestBed } from '@angular/core/testing';
import { provideTranslations } from '../../i18n/provide-translations';
import { DesignView } from './design-view';
import { vi } from 'vitest';
import hostTexts from '../../host/texts.en.json';
import { close, open, page, press, render, request } from '../../testing/harness';
import { accept, send, useFakeSockets } from '../../testing/live-server';
import { GameState } from '../game-state';
import { SETTLE } from '../settle';
import { Design } from './design';

const PIN = '482913';
const ADVANCE = `/api/games/${PIN}/advance`;

/** As the server sends it at a step: what is to come is hidden. */
const design = (step: number): Design => ({
  rows: [
    [
      {
        id: 'a1',
        blocks: [
          { id: 'c1', block: 'text', text: 'It is an island country.' },
          step >= 2
            ? { id: 'c2', block: 'text', text: 'Its capital is Wellington.', step: 2 }
            : { id: 'c2', block: 'text', step: 2, hidden: true },
          { id: 'c3', block: 'media', step: 3, hidden: true },
        ],
      },
    ],
    [{ id: 'a2', blocks: [{ id: 'f', block: 'field' }] }],
  ],
  asks: [{ id: 'k1', do: 'type', blocks: ['f'] }],
  stepPoints: [650, 300],
});

let revision = 0;

async function at(role: 'host' | 'player', step: number): Promise<void> {
  await send({
    revision: ++revision,
    role,
    state: 'QUESTION_OPEN',
    questionNumber: 1,
    questionCount: 2,
    question: {
      design: design(step),
      timing: 'none',
      maxPoints: [1000, 650, 300][step - 1],
      step,
      stepCount: 3,
    },
    playing: true,
    players: [],
    playerCount: 1,
    answers: { received: 0, expected: 1 },
    me: { nickname: 'Åsa', points: 0, rank: 1 },
  } satisfies Partial<GameState>);
  await vi.waitFor(async () => {
    await render();
    expect(page.querySelector('app-design-view')).not.toBeNull();
  });
}

async function join(role: 'host' | 'player'): Promise<void> {
  useFakeSockets();
  localStorage.setItem(`sunquizzed.token.${role}.${PIN}`, 'secret');
  await open(role === 'host' ? `/host/${PIN}` : `/play/${PIN}`);
  await accept();
}

const status = () =>
  page.querySelector('app-clue-status')!.textContent!.replace(/\s+/g, ' ').trim();
const soon = () => [...page.querySelectorAll('app-design-soon')].map((s) => s.textContent!.trim());

afterEach(() => {
  close();
  localStorage.clear();
  TestBed.resetTestingModule();
});

describe('Clues', () => {
  it('shows a player which clue there is and what it gives, and where the next ones come', async () => {
    await join('player');
    await at('player', 1);
    expect(status()).toBe('Clue 1 of 3, 1,000 points');
    expect(soon()).toEqual(['Clue 2', 'Clue 3']);
    expect(page.textContent).not.toContain('Wellington');

    await at('player', 2);
    expect(status()).toBe('Clue 2 of 3, 650 points');
    expect(soon()).toEqual(['Clue 3']);
    expect(page.textContent).toContain('Its capital is Wellington.');
  });

  it('lets the host bring the next clue, once for each, and end the question at the last', async () => {
    await join('host');
    await at('host', 1);
    expect(status()).toBe('Clue 1 of 3, 1,000 points');
    await press(hostTexts.host.nextClue);
    const sent = request('POST', ADVANCE);
    expect(sent.request.body).toEqual({ state: 'QUESTION_OPEN', questionNumber: 1, step: 1 });
    sent.flush(null, { status: 204, statusText: 'No Content' });

    await at('host', 2);
    // The second press of a double press does nothing.
    await press(hostTexts.host.nextClue);
    await new Promise((resolve) => setTimeout(resolve, SETTLE));
    await at('host', 3);
    await new Promise((resolve) => setTimeout(resolve, SETTLE));
    await press(hostTexts.host.closeNow);
    const last = request('POST', ADVANCE);
    expect(last.request.body.step).toBe(3);
    last.flush(null, { status: 204, statusText: 'No Content' });
  });
});

describe('Clues that replace the one before', () => {
  /** The texts that are seen, in a design at a step. */
  async function seen(blocks: Design['rows'][number][number]['blocks']): Promise<string[]> {
    const fixture = TestBed.createComponent(DesignView);
    fixture.componentRef.setInput('screen', 'phone');
    fixture.componentRef.setInput('design', {
      rows: [
        [{ id: 'a0', blocks: [{ id: 'h', block: 'text', text: 'Elsewhere' }] }],
        [{ id: 'a1', blocks }],
        [{ id: 'a2', blocks: [{ id: 'f', block: 'field' }] }],
      ],
      asks: [{ id: 'k1', do: 'type', blocks: ['f'] }],
      replaceClues: true,
    } satisfies Design);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return [...element.querySelectorAll('.di:not(.d-off) .d-words')].map((words) =>
      words.textContent!.trim(),
    );
  }
  const question = { id: 'q', block: 'text', text: 'Guess the country', stays: true };
  const first = { id: 'c1', block: 'text', text: 'Is it an island?' };

  beforeEach(() => TestBed.configureTestingModule({ providers: [provideTranslations()] }));

  it('takes the place of what its area showed, and leaves what stays and other areas', async () => {
    const coming = { id: 'c2', block: 'text', step: 2, hidden: true };
    expect(await seen([question, first, coming])).toEqual([
      'Elsewhere',
      'Guess the country',
      'Is it an island?',
    ]);
    const second = { id: 'c2', block: 'text', text: 'Sheep', step: 2 };
    expect(await seen([question, first, second])).toEqual([
      'Elsewhere',
      'Guess the country',
      'Sheep',
    ]);
    // Once closed all is sent: the last one stays.
    const third = { id: 'c3', block: 'text', text: 'Wellington', step: 3 };
    expect(await seen([question, first, second, third])).toEqual([
      'Elsewhere',
      'Guess the country',
      'Wellington',
    ]);
  });
});
