import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import en from '../../../public/i18n/en.json';
import sv from '../../../public/i18n/sv.json';
import lazy from '../account/texts.en.json';
import {
  answer,
  close,
  filled,
  http,
  loseConnection,
  open,
  page,
  press,
  render,
  signedIn,
  until,
} from '../testing/harness';
import {
  MULTIPLE_CHOICE,
  TRUE_OR_FALSE,
  freeText,
  pairingQuestion,
  question,
  rightPairs,
  trueOrFalse,
} from '../testing/questions';

const anna = { username: 'anna' };
const game = (number: number, changes: object = {}) => ({
  gameId: `g${number}`,
  finishedAt: '2026-12-28T18:30:00Z',
  quizTitle: `Quiz ${number}`,
  place: 2,
  points: 1500,
  playerCount: 5,
  correct: 3,
  questionsPlayed: 4,
  questionCount: 4,
  ...changes,
});
const games = (from: number, count: number) =>
  Array.from({ length: count }, (_each, index) => game(from + index));

const text = () => page.textContent!.replace(/\s+/g, ' ');
const heading = () => page.querySelector('h1')?.textContent?.trim();
const links = () => [...page.querySelectorAll<HTMLAnchorElement>('a.game')];

async function go(url: string) {
  await TestBed.inject(Router).navigateByUrl(url);
  await render();
}

beforeEach(() => {
  localStorage.clear();
  signedIn(anna);
});
afterEach(close);

describe('The games that were played', () => {
  it('are listed with place, points and what was right', async () => {
    await open('/history');
    expect(text()).toContain(lazy.history.loading);
    await answer('GET', '/api/results/played', { games: [game(1, { questionCount: 6 })] });

    expect(links()[0].getAttribute('href')).toBe('/history/played/g1');
    expect(text()).toContain('Quiz 1');
    expect(text()).toContain(filled(lazy.history.place, { place: 2, count: 5 }));
    expect(text()).toContain(filled(en.game.points, { points: '1,500' }));
    expect(text()).toContain(filled(lazy.history.correct, { correct: 3, count: 4 }));
    expect(text()).toContain(filled(lazy.history.endedEarly, { played: 4, count: 6 }));
    expect(TestBed.inject(Title).getTitle()).toContain(lazy.titles.history);
  });

  it('gives no place without points, as during the game', async () => {
    await open('/history');
    await answer('GET', '/api/results/played', { games: [game(1, { points: 0, place: 1 })] });

    expect(text()).not.toContain(filled(lazy.history.place, { place: 1, count: 5 }));
  });

  it('says that there are none yet, and where they come from', async () => {
    await open('/history');
    await answer('GET', '/api/results/played', { games: [] });

    expect(text()).toContain(lazy.history.playedEmpty);
    expect(text()).toContain(lazy.history.playedEmptyHint);
  });

  it('come a page at a time, and the newly shown take no press at once', async () => {
    await open('/history');
    await answer('GET', '/api/results/played', { games: games(1, 20), next: 'g20' });

    await press(lazy.history.more);
    await press(lazy.history.more);
    await answer('GET', '/api/results/played?before=g20', { games: games(21, 2) });

    expect(links()).toHaveLength(22);
    expect(links()[19].classList).not.toContain('settling');
    expect(links()[20].classList).toContain('settling');
    expect(text()).not.toContain(lazy.history.more);
  });

  it('keep what is shown when the next page does not come', async () => {
    await open('/history');
    await answer('GET', '/api/results/played', { games: games(1, 20), next: 'g20' });

    await press(lazy.history.more);
    await loseConnection('GET', '/api/results/played?before=g20');

    expect(links()).toHaveLength(20);
    expect(text()).toContain(en.errors.noAnswer);
    expect(text()).toContain(lazy.history.more);
  });

  it('can be asked for again when they did not come', async () => {
    await open('/history');
    await loseConnection('GET', '/api/results/played');
    expect(text()).toContain(en.errors.noAnswer);

    await press(en.errors.retry);
    await answer('GET', '/api/results/played', { games: [game(1)] });

    expect(links()).toHaveLength(1);
  });

  it('need a login, which leads back to them', async () => {
    signedIn(null);
    await open('/history');
    await answer('GET', '/api/results/played', { code: 'login_required' }, 401);

    expect(text()).toContain(lazy.history.loginTitle);
    expect(page.querySelector('a[href^="/api/login"]')!.getAttribute('href')).toContain(
      encodeURIComponent('/history'),
    );
  });

  it('are where they were left when one of them has been looked at', async () => {
    await open('/history');
    await answer('GET', '/api/results/played', { games: games(1, 20), next: 'g20' });
    await press(lazy.history.more);
    await answer('GET', '/api/results/played?before=g20', { games: games(21, 3) });

    links()[21].click();
    // The page of a game is fetched first, which takes no fixed number of turns.
    await until(() => expect(page.querySelector('app-game-page')).not.toBeNull());
    await answer('GET', '/api/results/played/g22', detail());
    await answer('GET', '/api/question-types', { questionTypes: [] });
    await go('/history');

    expect(links()).toHaveLength(23);
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(links()[21]);

    // A later visit asks again.
    await go('/history/hosted');
    await answer('GET', '/api/results/hosted', { games: [] });
    await go('/history');
    await answer('GET', '/api/results/played', { games: [game(1)] });
  });
});

const bo = { username: 'bo' };
const lapsed = { lapsed: true };

/** The tab comes back into view, and the server now says this. */
async function comeBack(account: object | null) {
  signedIn(account);
  window.dispatchEvent(new Event('focus'));
  await render();
  // The page that is shown again asks who is here before it asks for anything.
  await render();
}

/** A game that was played asks for the types too; a list does not. */
async function answerTypes() {
  for (const types of http.match('/api/question-types').filter((each) => !each.cancelled)) {
    types.flush({ questionTypes: [] });
  }
  await render();
}

const hidden = () => page.querySelector('.guarded')?.hasAttribute('hidden');
const card = () => page.querySelector('main.hero')?.textContent;

/** Anna's list, and from it one of her games. */
async function openedFromList() {
  await open('/history');
  await answer('GET', '/api/results/played', { games: [game(22)] });
  links()[0].click();
  await until(() => expect(page.querySelector('app-game-page')).not.toBeNull());
  await answer('GET', '/api/results/played/g22', detail());
  await answer('GET', '/api/question-types', { questionTypes: [] });
}

describe('A list that is come back to', () => {
  it('is not shown to another user', async () => {
    await openedFromList();
    signedIn(bo);

    await go('/history');

    expect(links()).toHaveLength(0);
    await answer('GET', '/api/results/played', { games: [game(1)] });
    expect(text()).not.toContain('Quiz 22');
  });

  it('is not shown when the login has ended', async () => {
    await openedFromList();
    signedIn(lapsed);

    await go('/history');

    expect(links()).toHaveLength(0);
    await answer('GET', '/api/results/played', { code: 'login_required' }, 401);
    expect(text()).toContain(lazy.history.loginTitle);
    expect(text()).not.toContain('Quiz 22');
  });

  it('is not shown through "your games" or back after the login has ended', async () => {
    await openedFromList();
    signedIn(lapsed);

    page.querySelector<HTMLAnchorElement>('a.back')!.click();
    await render();
    await render();
    await answer('GET', '/api/results/played', { code: 'login_required' }, 401);
    expect(text()).toContain(lazy.history.loginTitle);
    expect(links()).toHaveLength(0);

    // The browser's back, to the game.
    await go('/history/played/g22');
    await render();
    for (const types of http.match('/api/question-types')) {
      types.flush({ questionTypes: [] });
    }
    await answer('GET', '/api/results/played/g22', { code: 'login_required' }, 401);
    expect(text()).toContain(lazy.history.loginTitle);
    expect(text()).not.toContain('Quiz 22');
  });

  it('is not shown before the server has said who is here', async () => {
    await openedFromList();
    signedIn(undefined);

    await go('/history');

    expect(links()).toHaveLength(0);
    signedIn(bo);
    await answer('GET', '/api/account', bo);
    expect(links()).toHaveLength(0);
    await answer('GET', '/api/results/played', { games: [] });
    expect(text()).toContain(lazy.history.playedEmpty);
  });

  it('asks for the following page only as its owner', async () => {
    await open('/history');
    await answer('GET', '/api/results/played', { games: games(1, 20), next: 'g20' });
    signedIn(lapsed);

    await press(lazy.history.more);
    await answer('GET', '/api/results/played?before=g20', { code: 'login_required' }, 401);

    expect(hidden()).toBe(true);
    expect(card()).toContain(en.account.lapsed);
  });
});

describe.each([
  ['The list', '/history', '/api/results/played', () => ({ games: [game(22)] })],
  ['One game', '/history/played/g22', '/api/results/played/g22', () => detail()],
])('%s, on the screen', (_, url, api, body) => {
  const shown = async () => {
    await answer('GET', api, body());
    await answerTypes();
  };

  it('is hidden from whoever else is here, and fetched again for its owner', async () => {
    await open(url);
    await shown();

    await comeBack(bo);
    expect(hidden()).toBe(true);
    expect(card()).toContain(en.away.otherUser);

    await comeBack(lapsed);
    expect(card()).toContain(en.account.lapsed);

    await comeBack(anna);
    await shown();
    expect(hidden()).toBe(false);
  });

  it('is fetched when a login made elsewhere reaches a page that asked for one', async () => {
    signedIn(null);
    await open(url);
    await answer('GET', api, { code: 'login_required' }, 401);

    await comeBack(anna);
    await shown();

    expect(text()).toContain('Quiz 22');
    expect(text()).not.toContain(lazy.history.loginTitle);
  });
});

function detail(changes: object = {}) {
  const asked = (number: number, result: object, live = question()) => ({
    number,
    maxPoints: 1000,
    content: live.content,
    input: live.input,
    solution: { block: 'choice-match', correct: [live.input!['options'] && 'a'] },
    ...result,
  });
  return {
    ...game(22),
    questions: [
      asked(1, { answer: { selected: ['a'] }, share: 1, points: 900 }),
      asked(2, { answer: { selected: ['b'] }, share: 0, points: 0 }),
      asked(3, { share: 0, points: 0 }),
      asked(4, {}),
    ],
    ...changes,
  };
}

describe('One game that was played', () => {
  const outcomes = () =>
    [...page.querySelectorAll('.outcome')].map((each) =>
      [...each.children]
        .map((part) => part.textContent!.trim())
        .filter(Boolean)
        .join(' '),
    );
  const option = (nth: number, name: string) => {
    const options = page.querySelectorAll('ol > li').item(nth).querySelectorAll('.option');
    return options.item(['Oslo', 'Bergen', 'Umeå'].indexOf(name)).textContent!.trim();
  };

  async function opened(body: object = detail()) {
    await open('/history/played/g22');
    await answer('GET', '/api/results/played/g22', body);
  }

  it('shows a question with a design as it was played', async () => {
    const design = {
      rows: [
        [
          { id: 'a1', blocks: [{ id: 'q', block: 'text', text: 'Which flag?' }] },
          {
            id: 'a2',
            blocks: [
              { id: 'b1', block: 'text', text: 'The left' },
              { id: 'b2', block: 'text', text: 'The right' },
            ],
          },
        ],
      ],
      asks: [{ id: 'k1', do: 'click', blocks: ['b1', 'b2'], pick: 'one' }],
    };
    const answered = { answer: { k1: ['b2'] }, solution: { k1: ['b1'] }, share: 0, points: 0 };
    await opened(detail({ questions: [{ number: 1, maxPoints: 1000, design, ...answered }] }));

    await answerTypes();
    await render();

    const cards = [...page.querySelectorAll('.dc')].map((card) =>
      card.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(page.textContent).toContain('Which flag?');
    expect(cards).toEqual([
      `A The left ${en.result.correctOne}`,
      `B The right ${en.result.wrong} ${en.answer.yours}`,
    ]);
    expect(outcomes()[0]).toContain(en.result.wrong);
    expect(page.querySelector('li h2')!.textContent!.trim()).toBe('Which flag?');
  });

  it('shows each question with what was picked and what was right', async () => {
    await opened();
    await answer('GET', '/api/question-types', { questionTypes: [] });

    expect(heading()).toBe('Quiz 22');
    expect(option(0, 'Oslo')).toContain(en.result.correctOne);
    expect(option(0, 'Oslo')).toContain(en.answer.yours);
    expect(option(1, 'Bergen')).toContain(en.answer.yours);
    expect(option(1, 'Bergen')).not.toContain(en.result.correctOne);
    expect(outcomes()).toEqual([
      `${en.result.right} ${filled(en.game.points, { points: 900 })}`,
      `${en.result.wrong} ${filled(en.game.points, { points: 0 })}`,
      `${lazy.history.noAnswer} ${filled(en.game.points, { points: 0 })}`,
      lazy.history.notIn,
    ]);
  });

  it('marks a wrong pick, and says where several could be picked', async () => {
    const live = question();
    const asked = {
      number: 1,
      maxPoints: 1000,
      content: live.content,
      input: { ...live.input!, multiple: true },
      solution: { block: 'choice-match', correct: ['a'] },
      answer: { selected: ['a', 'b'] },
      share: 0,
      points: 0,
    };
    await opened(detail({ questions: [asked] }));
    await answer('GET', '/api/question-types', { questionTypes: [] });

    expect(text()).toContain(en.answer.selectAll);
    expect(option(0, 'Bergen')).toContain(en.result.wrong);
    expect(option(0, 'Bergen')).toContain(en.answer.yours);
    expect(option(0, 'Oslo')).not.toContain(en.result.wrong);
    expect(option(0, 'Umeå')).not.toContain(en.result.wrong);
  });

  it('says nothing of picking several where one was to be picked', async () => {
    await opened();
    await answer('GET', '/api/question-types', { questionTypes: [] });

    expect(text()).not.toContain(en.answer.selectAll);
    expect(option(1, 'Bergen')).toContain(en.result.wrong);
  });

  it('shows the fixed options of a type in the language of the app', async () => {
    const types = [
      { id: MULTIPLE_CHOICE, input: { block: 'choice', multiple: true } },
      { id: TRUE_OR_FALSE, input: trueOrFalse.input },
    ];
    const asked = {
      number: 1,
      maxPoints: 1000,
      content: trueOrFalse.content,
      input: trueOrFalse.input,
      solution: { block: 'choice-match', correct: ['true'] },
    };
    await opened(detail({ questions: [asked] }));
    await answer('GET', '/api/question-types', { questionTypes: types });
    await press('Svenska');
    await answer('GET', 'i18n/sv.json', sv);

    const options = [...page.querySelectorAll('.option')].map((each) => each.textContent!.trim());
    expect(options[0]).toContain(sv.questionType[TRUE_OR_FALSE].options.true);
    expect(options[1]).toContain(sv.questionType[TRUE_OR_FALSE].options.false);
    localStorage.clear();
  });

  it('shows no option before the types are known, and asks again if they do not come', async () => {
    await opened();
    expect(page.querySelectorAll('.option')).toHaveLength(0);

    await loseConnection('GET', '/api/question-types');
    expect(page.querySelectorAll('.option')).toHaveLength(0);
    expect(text()).toContain(en.errors.noAnswer);

    await press(en.errors.retry);
    await answer('GET', '/api/results/played/g22', detail());
    await answer('GET', '/api/question-types', { questionTypes: [] });
    expect(page.querySelectorAll('.option').length).toBeGreaterThan(0);
  });

  it('says when the game is not among the user’s', async () => {
    await open('/history/played/other');
    await answer('GET', '/api/results/played/other', { code: 'result_not_found' }, 404);

    expect(heading()).toBe(lazy.errors.result_not_found);
  });
});

describe('The games that were hosted', () => {
  it('are listed with how many played', async () => {
    await open('/history/hosted');
    await answer('GET', '/api/results/hosted', { games: [game(1, { playerCount: 1 })] });

    expect(text()).toContain(en.host.onePlayer);
    expect(links()[0].getAttribute('href')).toBe('/history/hosted/g1');
  });

  it('show a deleted player without a name, and say why', async () => {
    await open('/history/hosted/g1');
    await answer('GET', '/api/results/hosted/g1', {
      ...game(1),
      players: [
        { place: 1, points: 900 },
        { place: 2, nickname: 'Bo', points: 500, you: true },
      ],
    });

    const players = [...page.querySelectorAll('.players li')].map((each) =>
      each.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(players[0]).toContain(lazy.history.deletedPlayer);
    expect(players[1]).toContain(`Bo (${lazy.history.you})`);
    expect(text()).toContain(lazy.history.deletedNote);
    expect(http.match('/api/question-types')).toEqual([]);
  });

  it('say nothing of deleted players when every name is there', async () => {
    await open('/history/hosted/g1');
    await answer('GET', '/api/results/hosted/g1', {
      ...game(1),
      players: [{ place: 1, nickname: 'Bo', points: 500 }],
    });

    expect(text()).not.toContain(lazy.history.deletedNote);
  });
});

describe('A free text question in the history', () => {
  const asked = (number: number, result: object) => ({
    number,
    maxPoints: 1000,
    content: freeText().content,
    input: freeText().input,
    solution: { block: 'text-match', accepted: ['Oslo', 'Christiania'] },
    ...result,
  });

  it('shows what was written and accepted, also for an answer that was never judged', async () => {
    await open('/history/played/g22');
    await answer(
      'GET',
      '/api/results/played/g22',
      detail({
        questions: [
          asked(1, { answer: { text: 'oslo' }, share: 1, points: 900 }),
          asked(2, { answer: { text: 'Kristiania' } }),
          asked(3, {}),
        ],
      }),
    );
    await answer('GET', '/api/question-types', { questionTypes: [] });

    const questions = [...page.querySelectorAll('ol > li.card')].map((each) =>
      each.textContent!.replace(/\s+/g, ' '),
    );
    expect(questions[0]).toContain('oslo');
    expect(questions[0]).toContain('Christiania');
    expect(questions[0]).toContain(en.result.right);
    expect(questions[1]).toContain('Kristiania');
    expect(questions[1]).toContain(lazy.history.notJudged);
    expect(questions[1]).not.toContain(lazy.history.notIn);
    expect(questions[2]).toContain(lazy.history.notIn);
  });

  it('shows the right pairs, and what the player had where that was wrong', async () => {
    const { content, input } = pairingQuestion();
    await open('/history/played/g22');
    await answer(
      'GET',
      '/api/results/played/g22',
      detail({
        questions: [
          asked(1, {
            content,
            input,
            solution: rightPairs,
            answer: { pairs: { no: 'c', se: 'b', dk: 'a' } },
            share: 0,
            points: 0,
          }),
        ],
      }),
    );
    await answer('GET', '/api/question-types', { questionTypes: [] });

    const pairs = [...page.querySelectorAll('app-pairing-correct li')].map((pair) =>
      pair.textContent!.replace(/\s+/g, ' ').trim(),
    );
    expect(pairs).toHaveLength(3);
    expect(pairs[1]).toBe(`Sweden ${en.board.goesWith} Stockholm You had: Copenhagen`);
  });
});

describe('A scale in a played game', () => {
  it('shows where one placed, what is right and, where saved, the points', async () => {
    await open('/history/played/g22');
    await answer('GET', '/api/results/played/g22', {
      ...game(22),
      questions: [
        {
          number: 1,
          maxPoints: 100,
          design: {
            rows: [
              [{ id: 'a1', blocks: [{ id: 's', block: 'scale', min: 1900, max: 2000 }] }],
              [{ id: 'a2', blocks: [{ id: 'b1', block: 'text', text: 'Moon landing' }] }],
            ],
            asks: [{ id: 'k1', do: 'place', blocks: ['b1'], on: 's', rule: 'near' }],
          },
          solution: { k1: { b1: 1969 } },
          answer: { k1: { b1: 1967 } },
          share: 0.9,
          points: 90,
        },
      ],
    });
    await answerTypes();
    await until(() => expect(page.querySelector('app-scale-line')).not.toBeNull());

    expect(page.querySelector('app-scale-line')!.textContent!.replace(/\s+/g, ' ')).toContain(
      'Right: 1969 You: 1967 2 off +90',
    );
  });

  it('gives each thing the points the server says for the answer', async () => {
    await open('/history/played/g22');
    await answer('GET', '/api/results/played/g22', {
      ...game(22),
      questions: [
        {
          number: 1,
          // Of the clue at which it was answered; the design still has those of every clue.
          maxPoints: 250,
          design: {
            stepPoints: [150],
            rows: [
              [{ id: 'a1', blocks: [{ id: 'h1', block: 'text', text: 'Mammals' }] }],
              [{ id: 'a2', blocks: [{ id: 'b1', block: 'text', text: 'Whale' }] }],
            ],
            asks: [{ id: 'k1', do: 'drag', blocks: ['b1'], to: ['a1'] }],
          },
          solution: { k1: { b1: 'a1' } },
          answer: { k1: { b1: 'a1' } },
          share: 1,
          points: 250,
          shares: { k1: { b1: 1 } },
        },
      ],
    });
    await answerTypes();
    await until(() => expect(page.querySelector('app-drag-board')).not.toBeNull());

    expect(page.querySelector('app-drag-board')!.textContent).toContain('+250');
  });
});
