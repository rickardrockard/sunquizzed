import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLANCE } from '../game/settle';
import { close, http, open, page, render, request, type, until } from '../testing/harness';

const ID = '5f0c2a3e-0000-4000-8000-000000000001';
const URL = `/api/shares/${ID}`;

const board = {
  title: 'Huvudstäder',
  questionCount: 1,
  open: true,
  finished: 1,
  leaderboard: [{ rank: 1, number: 1, nickname: 'Bo', points: 2 }],
};

const design = {
  rows: [
    [
      {
        id: 'a1',
        blocks: [
          { id: 'oslo', block: 'text', text: 'Oslo' },
          { id: 'bergen', block: 'text', text: 'Bergen' },
        ],
      },
    ],
  ],
  asks: [{ id: 'k1', do: 'click', blocks: ['oslo', 'bergen'] }],
};

const state = (more: object) => ({
  role: 'player',
  state: 'QUESTION_OPEN',
  quizTitle: 'Huvudstäder',
  questionNumber: 1,
  questionCount: 1,
  question: { design, timing: 'none', maxPoints: 1 },
  me: { nickname: 'Åsa', points: 0 },
  playing: true,
  ...more,
});

const closed = state({
  state: 'QUESTION_CLOSED',
  solution: { k1: ['oslo'] },
  answer: { k1: ['oslo'] },
  result: { share: 1, points: 1, maxPoints: 1 },
  me: { nickname: 'Åsa', points: 1 },
});

let skipped = 0;
const words = () => page.textContent!.replace(/\s+/g, ' ');
const press = async (name: string) => {
  const found = [...page.querySelectorAll('button')].find((each) =>
    each.textContent!.includes(name),
  )!;
  found.click();
  await render();
};
const fetched = async (body: object) => {
  await until(() => request('GET', `${URL}/run`).flush(body));
};

async function front(next: object = {}): Promise<void> {
  await open(`/q/${ID}`);
  await until(() => request('GET', `${URL}/board`).flush({ ...board, ...next }));
}

describe('a shared quiz', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    skipped = 0;
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + skipped);
  });
  afterEach(() => {
    close();
    vi.restoreAllMocks();
  });

  it('is started with a nickname, played to the end and ranked', async () => {
    await front();
    expect(words()).toContain('Huvudstäder');
    expect(words()).toMatch(/1 ?Bo ?2/);

    await type('#nickname', 'Åsa');
    await press('Start');
    const start = request('POST', `${URL}/runs`);
    expect(start.request.body).toMatchObject({ nickname: 'Åsa' });
    expect(start.request.body.asAccount).toBeUndefined();
    start.flush({ token: 'secret' }, { status: 201, statusText: 'Created' });
    await fetched(state({}));
    await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());

    skipped += GLANCE;
    await press('Oslo');
    await press('Send answer');
    const answered = request('POST', `${URL}/run/answers`);
    expect(answered.request.headers.get('Game-Token')).toBe('secret');
    expect(answered.request.body).toEqual({ questionNumber: 1, answer: { k1: ['oslo'] } });
    answered.flush(null, { status: 204, statusText: 'No Content' });
    await fetched(closed);
    await until(() => expect(words()).toContain('See the result'));
    expect(words()).not.toContain('host');

    skipped += GLANCE;
    await press('See the result');
    const advance = request('POST', `${URL}/run/advance`);
    expect(advance.request.body).toEqual({ state: 'QUESTION_CLOSED', questionNumber: 1 });
    advance.flush(null);
    await fetched(
      state({
        state: 'FINISHED',
        question: undefined,
        me: { nickname: 'Åsa', points: 1, rank: 2 },
      }),
    );
    await until(() =>
      request('GET', `${URL}/board`).flush({
        ...board,
        finished: 2,
        leaderboard: [...board.leaderboard, { rank: 2, number: 2, nickname: 'Åsa', points: 1 }],
      }),
    );
    expect(words()).toContain('You came 2nd');
    expect(words()).toContain('Bo');
  });

  it('is gone on with after a reload', async () => {
    localStorage.setItem(`sunquizzed.token.player.${ID}`, 'secret');
    await open(`/q/${ID}`);
    await fetched(closed);
    await until(() => expect(words()).toContain('See the result'));
  });

  it('says why nobody new can start, and keeps a nickname that was taken at its field', async () => {
    await front();
    await type('#nickname', 'Bo');
    await press('Start');
    request('POST', `${URL}/runs`).flush(
      { code: 'nickname_taken' },
      { status: 409, statusText: 'Conflict' },
    );
    await render();
    expect(page.querySelector('#nickname-error')).not.toBeNull();
    close();

    await front({ open: false });
    expect(words()).toContain('This quiz is closed.');
    expect(page.querySelector('form')).toBeNull();
    expect(words()).toContain('Bo');
  });

  it('says that there is no such quiz', async () => {
    await open(`/q/${ID}`);
    await until(() =>
      request('GET', `${URL}/board`).flush(
        { code: 'share_not_found' },
        { status: 404, statusText: 'Not Found' },
      ),
    );
    expect(words()).toContain('There is no such shared quiz.');
  });

  // Drafts of a run go every 5 s, and the question closes in 3.
  it('keeps a change made 3 seconds before the end, which is not confirmed', async () => {
    localStorage.setItem(`sunquizzed.token.player.${ID}`, 'secret');
    await open(`/q/${ID}`);
    await fetched(
      state({
        question: {
          design,
          timing: 'limit',
          maxPoints: 1,
          timeLimitMillis: 20_000,
          timeLeftMillis: 3000,
        },
      }),
    );
    await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
    skipped += GLANCE;
    const end = Date.now() + 3000;
    const draft = () => http.expectOne(`${URL}/run/draft`);
    await press('Oslo');
    const first = await vi.waitFor(draft);
    expect(first.request.body.answer).toEqual({ k1: ['oslo'] });
    first.flush(null, { status: 204, statusText: 'No Content' });

    await press('Bergen');
    const second = await vi.waitFor(draft, { timeout: 2500 });

    expect(Date.now()).toBeLessThan(end);
    expect(second.request.body.answer).toEqual({ k1: ['bergen'] });
    second.flush(null, { status: 204, statusText: 'No Content' });
    http.expectNone(`${URL}/run/answers`);
  });

  it('goes through the pages with “Next”, and says after a question what comes', async () => {
    const sheet = (text: string) => ({
      rows: [[{ id: 'p', blocks: [{ id: 'w', block: 'text', text }] }]],
      asks: [],
    });
    const on = (number: number, text: string) =>
      state({
        state: 'PAGE',
        questionNumber: 0,
        question: undefined,
        page: { number, count: 2, design: sheet(text) },
        nextPage: number < 2,
      });
    const sent = async (body: object) => {
      await press('Next');
      const advance = request('POST', `${URL}/run/advance`);
      expect(advance.request.body).toEqual(body);
      advance.flush(null);
    };
    localStorage.setItem(`sunquizzed.token.player.${ID}`, 'secret');
    await open(`/q/${ID}`);
    await fetched(on(1, 'Welcome'));
    await until(() => expect(words()).toContain('Welcome'));
    skipped += GLANCE;

    await sent({ state: 'PAGE', questionNumber: 0, page: 1 });
    await fetched(on(2, 'Rules'));
    await until(() => expect(words()).toContain('Rules'));
    await until(() => expect(document.activeElement?.textContent).toBe('Info page'));
    // A press just after the page appeared takes no step.
    await press('Next');
    http.expectNone(`${URL}/run/advance`);
    skipped += GLANCE;
    await sent({ state: 'PAGE', questionNumber: 0, page: 2 });

    await fetched({ ...closed, nextPage: true });
    await until(() => expect(words()).toContain('Next'));
    expect(words()).not.toContain('See the result');
  });

  it('takes one clue at two presses just after each other', async () => {
    const clued = (step: number) =>
      state({ question: { design, timing: 'none', maxPoints: 1, step, stepCount: 3 } });
    localStorage.setItem(`sunquizzed.token.player.${ID}`, 'secret');
    await open(`/q/${ID}`);
    await fetched(clued(1));
    await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
    skipped += GLANCE;

    await press('Next clue');
    await press('Next clue');
    request('POST', `${URL}/run/advance`).flush(null);
    await fetched(clued(2));
    await until(() => expect(words()).toContain('Clue 2 of 3'));
    // The next clue has only just come: the press was made for the one before.
    await press('Next clue');
    http.expectNone(`${URL}/run/advance`);

    skipped += GLANCE;
    await press('Next clue');
    expect(request('POST', `${URL}/run/advance`).request.body).toMatchObject({ step: 2 });
  });
});
