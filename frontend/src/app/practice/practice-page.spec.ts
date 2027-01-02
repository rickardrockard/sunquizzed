import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GLANCE } from '../game/settle';
import {
  answer,
  button,
  close,
  http,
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
  pages: [],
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
// Without the switch for right or wrong at once.
const inputs = () => [...page.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])')];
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

/** Chooses an answer, which is judged only with the button. */
async function confirm(name: string, check: object): Promise<unknown> {
  [...page.querySelectorAll('button')].find((each) => each.textContent!.includes(name))!.click();
  await render();
  http.expectNone(`${URL}/check`);
  return pressAndCheck('Send answer', check);
}

async function toSecond(): Promise<void> {
  await confirm('Oslo', first);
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
    expect(await confirm('Oslo', first)).toEqual({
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
    await pressAndCheck('Send answer (2 of 2)', second(1));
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
    await pressAndCheck('Send answer (2 of 2)', second(1));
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
    const sent = await pressAndCheck('Send answer (2 of 2)', second(2));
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
    await pressAndCheck('Send answer (2 of 2)', { ...open, unruled: ['k2'] });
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
    await pressAndCheck('Send answer (2 of 2)', { ...unruled, unruled: ['k2'] });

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
      pages: [],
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

  describe('right or wrong at once', () => {
    /** The field is left, or Enter pressed: what is written there is the answer. */
    const done = async (selector: string) => {
      page.querySelector(selector)!.dispatchEvent(new Event('change'));
      await render();
    };
    const instant = () => page.querySelector<HTMLInputElement>('.instant input');
    const field = (id: string) => page.querySelector<HTMLInputElement>(`#field-${id}`)!;
    const wrong = {
      solution: { k3: { texts: ['Paris'] } },
      shares: { k3: 0 },
    };

    it('is on from the start: tells each part as it is done, and keeps the first answer', async () => {
      await practising();
      expect(instant()).toBeNull();
      await toSecond();
      expect(instant()!.checked).toBe(true);

      await type('#field-f2', 'London');
      http.expectNone(`${URL}/check`);
      await done('#field-f2');
      const sent = request('POST', `${URL}/check`);

      expect(sent.request.body).toEqual({
        quizId: 'q1',
        version: 3,
        number: 2,
        step: 1,
        part: true,
        answer: { k3: 'London' },
      });
      expect(field('f2').readOnly).toBe(true);
      sent.flush(wrong);
      await render();
      expect(words()).toMatch(/Wrong answer ?Right answer: Paris/);
      expect(field('f1').readOnly).toBe(false);
      expect(words()).not.toContain('Next question');

      close();
      await practising();
      await until(() => expect(inputs()).toHaveLength(2));
      expect(field('f2').readOnly).toBe(true);
      expect(words()).toMatch(/Wrong answer ?Right answer: Paris/);
    });

    it('judges a name of a list that is typed in full when the field is left', async () => {
      const design = quiz.questions[1].design;
      const listed = {
        design: {
          ...design,
          rows: [
            [
              {
                id: 'a2',
                blocks: [
                  { id: 'f1', block: 'field', list: ['Niger', 'Nigeria'] },
                  { id: 'f2', block: 'field' },
                ],
              },
            ],
          ],
        },
        timing: 'none',
        maxPoints: 1,
      };
      signedIn({ kind: 'user', username: 'asa' });
      await open('/quizzes/q1/practice');
      await until(() =>
        request('GET', QUIZ).flush({ ...quiz, questions: [quiz.questions[0], listed] }),
      );
      await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
      later();
      await toSecond();

      field('f1').focus();
      await type('#field-f1', 'niger');
      // Perhaps on the way to Nigeria: nothing is judged yet.
      http.expectNone(`${URL}/check`);

      field('f1').blur();
      await render();
      expect(request('POST', `${URL}/check`).request.body).toMatchObject({
        answer: { k2: 'Niger' },
      });
    });

    it('asks again about a part that did not get through', async () => {
      await practising();
      await toSecond();
      await type('#field-f2', 'London');
      await done('#field-f2');
      loseConnection('POST', `${URL}/check`);
      await render();

      await press('Try again');
      const sent = request('POST', `${URL}/check`);

      expect(sent.request.body).toMatchObject({ part: true, answer: { k3: 'London' } });
      sent.flush(wrong);
      await render();
      expect(words()).toContain('Right answer: Paris');
    });

    it('asks whether a typed text that is not listed counts, for that part', async () => {
      await practising();
      await toSecond();
      await type('#field-f1', 'Roma');
      await done('#field-f1');
      const unjudged = { solution: { k2: { texts: ['Rom'] } }, shares: {} };
      await answer('POST', `${URL}/check`, { ...unjudged, unruled: ['k2'] });
      expect(words()).toContain('You wrote “Roma”. Should it count as right?');

      later();
      button('Yes, it is right').click();
      await render();
      const sent = request('POST', `${URL}/check`);

      expect(sent.request.body).toMatchObject({ part: true, rulings: { k2: true } });
      sent.flush({ ...unjudged, shares: { k2: 1 } });
      await render();
      expect(words()).not.toContain('Should it count');
      expect(words()).toContain('Correct');
    });

    it('can be turned off, which the browser remembers', async () => {
      await practising();
      await toSecond();
      instant()!.click();
      await render();

      await type('#field-f1', 'Rom');
      await done('#field-f1');

      http.expectNone(`${URL}/check`);
      expect(field('f1').readOnly).toBe(false);
      close();
      await practising();
      await until(() => expect(inputs()).toHaveLength(2));
      expect(instant()!.checked).toBe(false);
    });

    it('says where a thing sorted wrong belongs, and keeps it there', async () => {
      const sorting = {
        ...quiz,
        questions: [
          {
            design: {
              rows: [
                [options('a1', 'Whale', 'Owl')],
                [options('mammals', 'Mammals'), options('birds', 'Birds')],
              ],
              asks: [{ id: 'k1', do: 'drag', blocks: ['whale', 'owl'], to: ['mammals', 'birds'] }],
            },
            timing: 'none',
            maxPoints: 1,
          },
        ],
      };
      signedIn({ kind: 'user', username: 'asa' });
      await open('/quizzes/q1/practice');
      await until(() => request('GET', QUIZ).flush(sorting));
      await until(() => expect(page.querySelector('app-drag-board')).not.toBeNull());
      later();

      await press('Whale');
      page.querySelectorAll<HTMLButtonElement>('button.aim')[1].click();
      await render();
      await answer('POST', `${URL}/check`, {
        solution: { k1: { whale: 'mammals' } },
        shares: { k1: { whale: 0 } },
      });

      expect(words()).toContain('Wrong: it belongs in Mammals');
      expect(page.querySelector('[data-drop="birds"] button[data-thing]')).toBeNull();
      expect(instant()).not.toBeNull();
    });
  });

  it('judges groups of choices with the button, not at a press', async () => {
    const groups = {
      ...quiz.questions[0],
      design: {
        rows: [[options('a1', 'Oslo', 'Bergen'), options('a2', 'Rom', 'Paris')]],
        asks: [ask('k1', 'oslo', 'bergen'), ask('k2', 'rom', 'paris')],
      },
    };
    signedIn({ kind: 'user', username: 'asa' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush({ ...quiz, questions: [groups] }));
    await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
    await until(() => expect(words()).toContain('Answer first (0 of 2)'));
    // Nothing here can be told at once, so there is nothing to switch.
    expect(page.querySelector('.instant')).toBeNull();
    later();

    const pressed = [...page.querySelectorAll<HTMLButtonElement>('.d-press')];
    pressed[1].click();
    await render();
    pressed[0].click();
    await render();
    pressed[3].click();
    await render();
    http.expectNone(`${URL}/check`);
    expect(pressed.map((each) => each.getAttribute('aria-disabled'))).toEqual([
      'false',
      'false',
      'false',
      'false',
    ]);

    const sent = await pressAndCheck('Send answer (2 of 2)', {
      design: groups.design,
      solution: { k1: ['oslo'], k2: ['paris'] },
      result: { share: 2, points: 2, right: 2, wrong: 0, missed: 0, maxPoints: 1, shares: {} },
    });
    expect(sent).toMatchObject({ answer: { k1: ['oslo'], k2: ['paris'] } });
    expect(sent).not.toHaveProperty('part');
  });

  it('shows the pages at their places, over a reload, and none in a round of what was wrong', async () => {
    const page_ = (after: number, text: string) => ({
      after,
      design: { rows: [[{ id: 'p', blocks: [{ id: text, block: 'text', text }] }]], asks: [] },
    });
    const paged = { ...quiz, pages: [page_(0, 'Start'), page_(0, 'Rules'), page_(2, 'Bye')] };
    const opened = async () => {
      signedIn({ kind: 'user', username: 'asa' });
      await open('/quizzes/q1/practice');
      await until(() => request('GET', QUIZ).flush(paged));
      await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
      later();
    };
    const goOn = async (name: string, shows: string) => {
      await press(name);
      await until(() => expect(words()).toContain(shows));
      later();
    };

    await opened();
    expect(words()).toContain('Start');
    expect(page.querySelector('h1')!.textContent).toBe('Info page');
    await press('Next');
    await until(() => expect(words()).toContain('Rules'));
    // A press just after the page appeared takes no step.
    await press('Next');
    expect(words()).toContain('Rules');

    close();
    await opened();
    expect(words()).toContain('Rules');
    await goOn('Next', 'Question 1 of 2');
    await confirm('Oslo', first);
    await goOn('Next question', 'Question 2 of 2');
    await until(() => expect(inputs()).toHaveLength(2));
    await type('#field-f1', 'Rom');
    await type('#field-f2', 'London');
    await pressAndCheck('Send answer (2 of 2)', second(1));
    // The last page comes before the result, which is sent already.
    await goOn('Next', 'Bye');
    await answer('POST', `${URL}/results`, {
      latest: result(2),
      best: result(2),
      better: true,
    });
    await press('See the result');
    http.expectNone(`${URL}/results`);

    later();
    await press('Practise what was wrong');
    await until(() => expect(words()).toContain('Only what was wrong'));
    expect(words()).not.toContain('Start');
  });

  it('takes one clue at two presses just after each other', async () => {
    const clued = {
      ...quiz,
      questions: [{ ...quiz.questions[1], maxPoints: 1000, step: 1, stepCount: 3 }],
    };
    signedIn({ kind: 'user', username: 'asa' });
    await open('/quizzes/q1/practice');
    await until(() => request('GET', QUIZ).flush(clued));
    await until(() => expect(inputs()).toHaveLength(2));
    const clue = (step: number) =>
      answer('GET', `${URL}/question?quizId=q1&version=3&number=1&step=${step}`, {
        ...clued.questions[0],
        step,
        maxPoints: 500,
      });

    await press('Next clue');
    await clue(2);
    await press('Next clue');
    http.expectNone((sent) => sent.url === `${URL}/question`);

    later();
    await press('Next clue');
    await clue(3);
  });

  describe('with a page after the last question', () => {
    const one = {
      ...quiz,
      questions: [quiz.questions[0]],
      pages: [
        {
          after: 1,
          design: {
            rows: [[{ id: 'p', blocks: [{ id: 't', block: 'text', text: 'Thanks' }] }]],
            asks: [],
          },
        },
      ],
    };
    const kept = { latest: result(1), best: result(1), better: true };
    const results = () => request('POST', `${URL}/results`);
    const opened = async () => {
      signedIn({ kind: 'user', username: 'asa' });
      await open('/quizzes/q1/practice');
      await until(() => request('GET', QUIZ).flush(one));
      await until(() => expect(page.querySelector('app-design-view')).not.toBeNull());
      later();
    };
    const toPage = async () => {
      await opened();
      await confirm('Oslo', first);
      await press('Next');
      await until(() => expect(words()).toContain('Thanks'));
      later();
    };

    it('saves the result when the question is passed, once', async () => {
      await toPage();
      results().flush(kept);
      await render();

      close();
      await opened();
      expect(words()).toContain('Thanks');
      http.expectNone(`${URL}/results`);
      await press('See the result');
      expect(words()).toContain('A new best!');

      close();
      signedIn({ kind: 'user', username: 'asa' });
      await open('/quizzes/q1/practice');
      await until(() => request('GET', QUIZ).flush(one));
      await until(() => expect(words()).toContain('A new best!'));
      http.expectNone(`${URL}/results`);
    });

    it('goes on while the result is on its way, and sends it no second time', async () => {
      await toPage();
      const sent = results();
      const go = [...page.querySelectorAll('button')].find((each) =>
        each.textContent!.includes('See the result'),
      )!;
      go.click();
      go.click();
      await render();
      expect(words()).toContain('Saving your best result');
      http.expectNone(`${URL}/results`);
      sent.flush(kept);
      await render();
      expect(words()).toContain('A new best!');
    });

    it('says nothing on the page if saving fails, and tries again with the result', async () => {
      const failure = { status: 500, statusText: 'Server Error' };
      await toPage();
      results().flush({ code: 'internal_error' }, failure);
      await render();
      expect(page.querySelector('[role=alert]')).toBeNull();

      await press('See the result');
      results().flush({ code: 'internal_error' }, failure);
      await render();
      expect(words()).toContain('The result could not be saved.');
      later();
      await press('Try again');
      results().flush(kept);
      await render();
      expect(words()).toContain('A new best!');
    });
  });
});
