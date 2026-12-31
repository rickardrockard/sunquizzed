import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLANCE } from '../game/settle';
import {
  answer,
  button,
  close,
  loseConnection,
  open,
  page,
  press,
  render,
  request,
  signedIn,
  type,
  until,
} from '../testing/harness';

const URL = '/api/practice';
const QUIZ = `${URL}?quizId=q1`;

const options = (id: string, ...texts: string[]) => ({
  id,
  blocks: texts.map((text) => ({ id: text.toLowerCase(), block: 'text', text })),
});

/** One question with a press that answers, and one with two things to type. */
const quiz = {
  version: 3,
  title: 'Huvudstäder',
  questions: [
    {
      design: { rows: [[options('a1', 'Oslo', 'Bergen')]], asks: [ask('k1', 'oslo', 'bergen')] },
      timing: 'none',
      maxPoints: 1,
    },
    {
      design: {
        rows: [[{ id: 'a2', blocks: [field('f1'), field('f2')] }]],
        asks: [
          { id: 'k2', do: 'type', blocks: ['f1'] },
          { id: 'k3', do: 'type', blocks: ['f2'] },
        ],
      },
      timing: 'none',
      maxPoints: 1,
    },
  ],
};

function ask(id: string, ...blocks: string[]) {
  return { id, do: 'click', blocks };
}

function field(id: string) {
  return { id, block: 'field' };
}

const first = {
  design: quiz.questions[0].design,
  solution: { k1: ['oslo'] },
  result: { share: 1, points: 1, maxPoints: 1 },
};
const second = (rightOfBoth: number) => ({
  design: quiz.questions[1].design,
  solution: { k2: { texts: ['Rom'] }, k3: { texts: ['Paris'] } },
  result: {
    share: rightOfBoth / 2,
    points: rightOfBoth,
    right: rightOfBoth,
    wrong: 2 - rightOfBoth,
    missed: 0,
    maxPoints: 1,
    shares: { k2: 1, k3: rightOfBoth === 2 ? 1 : 0 },
  },
});
const result = (right: number) => ({
  right,
  parts: 3,
  points: right,
  maxPoints: 3,
  at: '2026-12-30T12:00:00Z',
});

let skipped = 0;
const words = () => page.textContent!.replace(/\s+/g, ' ');
const inputs = () => [...page.querySelectorAll('input')];
/** Time passes, so that what has just appeared takes a press. */
const later = () => (skipped += GLANCE);

async function practising(): Promise<void> {
  signedIn({ kind: 'user', username: 'asa' });
  await open('/quizzes/q1/practice');
  await until(() => request('GET', QUIZ).flush(quiz));
  await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
  later();
}

async function pressAndCheck(name: string, check: object): Promise<unknown> {
  const found = [...page.querySelectorAll('button')].find((each) =>
    each.textContent!.includes(name),
  )!;
  found.click();
  await render();
  const sent = request('POST', `${URL}/check`);
  sent.flush(check);
  await render();
  later();
  return sent.request.body;
}

async function toSecond(): Promise<void> {
  await pressAndCheck('Oslo', first);
  await press('Next question');
  await until(() => expect(inputs()).toHaveLength(2));
  later();
}

describe('practising a quiz alone', () => {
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

  it('sends a question of one written part on Enter, as the live game does', async () => {
    const one = {
      ...quiz.questions[1],
      design: {
        rows: [[{ id: 'a2', blocks: [field('f1')] }]],
        asks: [{ id: 'k2', do: 'type', blocks: ['f1'] }],
      },
    };
    signedIn({ kind: 'user', username: 'asa' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush({ ...quiz, questions: [one] }));
    await until(() => expect(inputs()).toHaveLength(1));
    later();
    await type('#field-f1', 'Rom');

    inputs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await render();

    expect(request('POST', `${URL}/check`).request.body).toMatchObject({ answer: { k2: 'Rom' } });
  });

  it('judges each answer, keeps the result, and takes only what was wrong again', async () => {
    await practising();
    expect(await pressAndCheck('Oslo', first)).toEqual({
      quizId: 'q1',
      version: 3,
      number: 1,
      step: 1,
      answer: { k1: ['oslo'] },
    });
    expect(words()).toContain('Correct');
    expect(words()).toContain('+1 point');

    await press('Next question');
    await until(() => expect(inputs()).toHaveLength(2));
    later();
    await type('#field-f1', 'Rom');
    await type('#field-f2', 'London');
    await pressAndCheck('Done, 2 of 2', second(1));
    await press('See the result');
    const kept = request('POST', `${URL}/results`);
    expect(kept.request.body.answers).toEqual([
      { step: 1, answer: { k1: ['oslo'] } },
      { step: 1, answer: { k2: 'Rom', k3: 'London' } },
    ]);
    kept.flush({ latest: result(2), best: result(2), better: true });
    await render();
    expect(words()).toContain('A new best!');
  });

  it('shows the best at the end, and begins the next round with what was right filled in', async () => {
    await practising();
    await toSecond();
    await type('#field-f1', 'Rom');
    await type('#field-f2', 'London');
    await pressAndCheck('Done, 2 of 2', second(1));
    await press('See the result');
    await answer('POST', `${URL}/results`, {
      latest: result(2),
      best: result(3),
      better: false,
    });
    expect(words()).toContain('2 of 3 right');
    expect(words()).toContain('Your best: 3 of 3 right');

    later();
    await press('Practise what was wrong');
    await until(() => expect(inputs()).toHaveLength(1));
    later();
    expect(words()).toContain('Question 1 of 1');
    expect(words()).toMatch(/Rom ?Already right/);

    await type('#field-f2', 'Paris');
    const sent = await pressAndCheck('Done, 2 of 2', second(2));
    expect(sent).toMatchObject({ number: 2, answer: { k2: 'Rom', k3: 'Paris' } });
    await press('See the result');
    // Such a round is not kept.
    expect(words()).toContain('3 of 3 right');
    expect(words()).toContain('All right!');
  });

  it('asks whether a text that is not listed counts', async () => {
    await practising();
    await toSecond();
    await type('#field-f1', 'Roma');
    await type('#field-f2', 'Paris');
    const open = { ...second(2), result: undefined };
    await pressAndCheck('Done, 2 of 2', { ...open, unruled: ['k2'] });
    expect(words()).toContain('You wrote “Roma”. Should it count as right?');
    expect(words()).toContain('Right answer: Rom');
    expect(words()).not.toContain('Next question');

    expect(await pressAndCheck('Yes, it is right', second(2))).toMatchObject({
      rulings: { k2: true },
    });
    expect(words()).toContain('See the result');
  });

  it('rules at a later clue with the points of that clue', async () => {
    const clued = {
      ...quiz,
      questions: [{ ...quiz.questions[1], maxPoints: 1000, step: 1, stepCount: 2 }],
    };
    signedIn({ kind: 'user', username: 'asa' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush(clued));
    await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
    later();
    await press('Next clue');
    await answer('GET', `${URL}/question?quizId=q1&version=3&number=1&step=2`, {
      ...clued.questions[0],
      step: 2,
      maxPoints: 500,
    });
    later();
    await type('#field-f1', 'Roma');
    await type('#field-f2', 'Paris');
    const unruled = { ...second(2), result: undefined };
    await pressAndCheck('Done, 2 of 2', { ...unruled, unruled: ['k2'] });

    expect(words()).toContain('Clue 2 of 2, 500 points');
  });

  it('keeps one’s place over a reload, and keeps it from another user', async () => {
    await practising();
    await toSecond();
    await type('#field-f1', 'Rom');
    close();

    await practising();
    expect(words()).toContain('Question 2 of 2');
    expect(inputs()[0].value).toBe('Rom');
    close();

    // A page that was just loaded replaces nothing: the first press counts at once.
    signedIn({ kind: 'user', username: 'asa' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush(quiz));
    await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
    button('Show the answer').click();
    await render();
    request('POST', `${URL}/check`);
    close();

    signedIn({ kind: 'user', username: 'bo' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush(quiz));
    await until(() => expect(words()).toContain('Question 1 of 2'));
  });

  it('keeps what is filled in without a connection, and begins again with a changed quiz', async () => {
    await practising();
    await toSecond();
    await type('#field-f1', 'Rom');
    await press('Show the answer');
    later();
    await loseConnection('POST', `${URL}/check`);
    expect(words()).toContain('No answer');
    expect(inputs()[0].value).toBe('Rom');

    button('Show the answer').click();
    await render();
    await answer('POST', `${URL}/check`, { code: 'quiz_changed' }, 409);
    await until(() => request('GET', QUIZ).flush({ ...quiz, version: 4 }));
    await until(() => expect(words()).toContain('The quiz has changed, so it begins again.'));
    expect(words()).toContain('Question 1 of 2');
  });

  it('fills in the places that were right, which have stand-ins while open', async () => {
    const map = (...places: string[]) => ({
      rows: [
        [
          {
            id: 'a1',
            blocks: [
              {
                id: 'm',
                block: 'map',
                view: { west: 0, south: 40, east: 20, north: 60 },
                layers: ['borders'],
                marks: places.map((place, index) => ({ place, lat: 50, lon: 5 + index })),
              },
            ],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'name', blocks: ['m'] }],
    });
    const standIns = map('m0', 'm1');
    const places = {
      version: 1,
      title: 'Cities',
      questions: [{ design: standIns, timing: 'none', maxPoints: 1 }],
    };
    const got = { right: 1, parts: 2, points: 1, maxPoints: 2, at: '2026-12-30T12:00:00Z' };
    // Kept as after a check: one right, one wrong.
    localStorage.setItem(
      'sunquizzed.practice.asa.q1',
      JSON.stringify({
        version: 1,
        round: [1],
        all: true,
        at: 0,
        entries: [{ step: 1, answer: { k1: { m0: 'p1', m1: 'p1' } }, sent: true }],
      }),
    );
    signedIn({ kind: 'user', username: 'asa' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush(places));
    await until(() =>
      request('POST', `${URL}/check`).flush({
        design: map('p1', 'p2'),
        solution: { k1: ['p1', 'p2'] },
        result: {
          share: 0.5,
          points: 1,
          right: 1,
          wrong: 1,
          missed: 0,
          maxPoints: 1,
          shares: { k1: { p1: 1, p2: 0 } },
        },
      }),
    );
    later();
    await press('See the result');
    await answer('POST', `${URL}/results`, { latest: got, best: got, better: true });
    later();
    await press('Practise what was wrong');

    const kept = JSON.parse(localStorage.getItem('sunquizzed.practice.asa.q1')!);
    expect(kept.entries[0].answer).toEqual({ k1: { m0: 'p1' } });
    expect(kept.entries[0].fixed).toEqual({ k1: ['m0'] });
    // The map asks where its files are.
    request('GET', '/api/info');
    close();
  });
});
