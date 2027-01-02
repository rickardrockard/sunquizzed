import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { close, open, page, render, request, signedIn, until } from '../testing/harness';

const share = {
  id: 's1',
  title: 'Huvudstäder',
  quizId: 'q1',
  changed: true,
  open: true,
  createdAt: '2026-12-31T10:00:00Z',
  runs: 3,
  finished: 2,
};

/** One that asks something: without that it would be an info page. */
function question(id: string) {
  return { id, design: { rows: [], asks: [{ id: 'k1', do: 'click', blocks: [] }] } };
}

const quiz = {
  id: 'q1',
  title: 'Huvudstäder',
  version: 1,
  updatedAt: '2026-12-31T10:00:00Z',
  timing: { mode: 'none' },
  playback: 'host',
  questions: [question('a'), question('b')],
};

const words = () => page.textContent!.replace(/\s+/g, ' ');
const press = async (name: string) => {
  [...page.querySelectorAll<HTMLElement>('button')]
    .find((each) => each.textContent!.trim() === name)!
    .click();
  await render();
};

async function show(url: string, shares: object[] = [share], shared = quiz): Promise<void> {
  signedIn({ username: 'anna', nickname: 'Anna', admin: false });
  await open(url);
  await until(() => request('GET', '/api/shares').flush({ shares }));
  if (url !== '/shares') {
    request('GET', '/api/quizzes/q1').flush(shared);
  }
  await until(() => expect(page.querySelector('ul, button')).not.toBeNull());
}

describe('shared links', () => {
  beforeAll(() => {
    // jsdom has no modal dialogs.
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });
  afterEach(() => close());

  it('shows each link with its state, and closes it', async () => {
    await show('/shares');
    expect(words()).toContain('/q/s1');
    expect(words()).toContain('Open to new players');
    expect(words()).toContain('Started: 3. Finished: 2.');
    expect(words()).toContain('The quiz has changed since.');

    await press('Close');
    const patch = request('PATCH', '/api/shares/s1');
    expect(patch.request.body).toEqual({ open: false });
    patch.flush({ ...share, open: false });
    await render();
    expect(words()).toContain('Closed to new players');
  });

  it('takes a run off the leaderboard after asking', async () => {
    await show('/shares');
    await press('Leaderboard');
    await until(() =>
      request('GET', '/api/shares/s1/board').flush({
        title: 'Huvudstäder',
        questionCount: 2,
        open: true,
        finished: 1,
        leaderboard: [{ rank: 1, number: 7, nickname: 'Bo', points: 2 }],
      }),
    );
    await until(() => expect(words()).toContain('Bo'));
    page.querySelector<HTMLElement>('[aria-label="Take Bo off the leaderboard"]')!.click();
    await render();
    await press('Take off');
    request('DELETE', '/api/shares/s1/runs/7').flush(null);
  });

  it('makes a link of a quiz, and names the question that cannot be judged', async () => {
    await show('/quizzes/q1/share', [{ ...share, quizId: 'other', id: 's2' }]);
    expect(words()).toContain('No links yet.');

    await press('Make a link');
    const post = request('POST', '/api/shares');
    expect(post.request.body).toEqual({ quizId: 'q1' });
    post.flush(
      { code: 'quiz_not_shareable', errors: [{ pointer: '/questions/1', kind: 'required' }] },
      { status: 409, statusText: 'Conflict' },
    );
    await render();
    expect(words()).toContain('cannot be judged without a host');
    expect(
      [...page.querySelectorAll('a')]
        .find((each) => each.textContent!.includes('question 2'))!
        .getAttribute('href'),
    ).toBe('/quizzes/q1/studio/b');

    await press('Make a link');
    request('POST', '/api/shares').flush(share, { status: 201, statusText: 'Created' });
    await render();
    expect(words()).toContain('/q/s1');
    expect(words()).not.toContain('No links yet.');
  });

  it('counts no info page in the number of the question, and names a page as one', async () => {
    const heading = { id: 'p', design: { rows: [], asks: [] } };
    await show('/quizzes/q1/share', [], { ...quiz, questions: [heading, ...quiz.questions] });
    const refused = async (pointer: string) => {
      await press('Make a link');
      request('POST', '/api/shares').flush(
        { code: 'quiz_not_shareable', errors: [{ pointer, kind: 'required' }] },
        { status: 409, statusText: 'Conflict' },
      );
      await render();
    };
    const link = (named: string) =>
      [...page.querySelectorAll('a')].find((each) => each.textContent!.includes(named));

    // The place is among all entries: the third is the second question.
    await refused('/questions/2');
    expect(link('question 2')!.getAttribute('href')).toBe('/quizzes/q1/studio/b');

    await refused('/questions/0');
    expect(link('info page')!.getAttribute('href')).toBe('/quizzes/q1/studio/p');
  });
});
