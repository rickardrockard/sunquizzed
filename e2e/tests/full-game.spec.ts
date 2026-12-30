import { randomUUID } from 'node:crypto';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { test } from '../host';

const MULTIPLE_CHOICE = '0d7835a3-52f2-4291-9a76-09498e903d3f';
const TRUE_OR_FALSE = 'aa69e2f4-b35f-41c8-ab8b-4b4d17367812';
const PICK_ONE = '5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25';
const PHONE = { viewport: { width: 320, height: 568 }, hasTouch: true };

/** A quiz of this run's own. Its games end on their own. */
let quiz: { id: string; title: string };

test.beforeEach(async ({ request }) => {
  const title = `E2E Game ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  const { id, version } = await created.json();
  quiz = { id, title };
  const question = { id: randomUUID(), timeLimitSeconds: 60, readingTimeSeconds: 3, maxPoints: 1000 };
  const questions = [
    {
      ...question,
      timeLimitSeconds: 30,
      typeId: MULTIPLE_CHOICE,
      content: [{ text: 'Which are capitals?' }],
      input: {
        options: [
          { id: 'a', text: 'Oslo' },
          { id: 'b', text: 'Bergen' },
          { id: 'c', text: 'Stockholm' },
        ],
      },
      scoring: { correct: ['a', 'c'] },
    },
    {
      ...question,
      id: randomUUID(),
      typeId: TRUE_OR_FALSE,
      content: [{ text: 'Vänern is the larger lake.' }],
      input: {},
      scoring: { correct: ['true'] },
    },
    {
      // Worth one point however fast, so that two who get it right share a place.
      ...question,
      id: randomUUID(),
      maxPoints: 1,
      typeId: PICK_ONE,
      content: [{ text: 'Where is Oslo?' }],
      input: {
        options: [
          { id: 'a', text: 'Norway' },
          { id: 'b', text: 'Sweden' },
        ],
      },
      scoring: { correct: ['a'] },
    },
  ];
  for (const [index, data] of questions.entries()) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version + index}`, {
      data,
    });
    expect(added.status()).toBe(201);
  }
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

const heading = (page: Page) => page.getByRole('heading', { level: 1 });
/** Options that have just appeared take no press: a moment, as a player needs to read them. */
async function read(...phones: Page[]) {
  for (const phone of phones) {
    await expect(phone.locator('button.answer').first()).toBeVisible();
  }
  await phones[0].waitForTimeout(500);
}

const at = async (page: Page) => (await heading(page).boundingBox())!;

/** A phone each for these, in a game of this run's quiz, with the first question open. */
async function startGame(browser: Browser, host: Page, nicknames = ['Anna', 'Bo']) {
  await host.goto('/quizzes');
  await host.getByRole('button', { name: `Start game: “${quiz.title}”` }).click();
  await expect(host).toHaveURL(/\/host\/\d{6}$/);
  const pin = new URL(host.url()).pathname.split('/').pop()!;

  const contexts: BrowserContext[] = [];
  const phones: Page[] = [];
  for (const nickname of nicknames) {
    // Dan's phone is Swedish: one game is played in both languages at once.
    const context = await browser.newContext({
      ...PHONE,
      locale: nickname === 'Dan' ? 'sv-SE' : 'en-US',
    });
    const page = await context.newPage();
    await page.goto(`/play/${pin}`);
    await page.locator('#nickname').fill(nickname);
    await page.locator('button[type=submit]').click();
    await expect(heading(page)).toHaveText(nickname === 'Dan' ? 'Du är med!' : 'You’re in!');
    contexts.push(context);
    phones.push(page);
  }
  await host.getByRole('button', { name: 'Start the game' }).click();

  return { phones, contexts };
}

const number = (text: string) => Number(text.replace(/\D/g, ''));
const written = (value: number) => new Intl.NumberFormat('en').format(value);

/** The points for the question and in all, on a phone that shows a result. */
async function score(phone: Page) {
  const gained = await phone.locator('.gained').textContent();
  const total = await phone.getByRole('definition').last().textContent();
  return { gained: number(gained!), total: number(total!) };
}

/** The place that a phone shows with its result. Only for a player with points. */
const place = (phone: Page) => phone.getByRole('definition').first();

/** The standings between two questions, against what each phone, in this order, says. */
async function expectBoard(host: Page, scores: { gained: number; total: number }[]) {
  await expect(heading(host)).toHaveText('Leaderboard');
  const rows = host.getByRole('listitem');
  await expect(rows.locator('.name')).toHaveText(['Anna', 'Bo', 'Cissi', 'Dan', 'Eva']);
  // The first places have their medals, which say the place.
  await expect(rows.nth(0).locator('.rank .visually-hidden')).toHaveText('1st place');
  await expect(rows.nth(1).locator('.rank .visually-hidden')).toHaveText('2nd place');
  await expect(rows.locator('.gain')).toHaveText(
    scores.map(({ gained }) => `latest question +${written(gained)}`),
  );
  await expect(rows.locator('.total')).toHaveText(scores.map(({ total }) => written(total)));
}

test('a host and five players play a whole quiz', async ({ browser, page: host }) => {
  // Every question is first shown alone for some seconds.
  test.slow();
  const names = ['Anna', 'Bo', 'Cissi', 'Dan', 'Eva'];
  // What the policy of the app's pages blocks breaks a part of the app without a word on the screen.
  const blocked: string[] = [];
  host.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) {
      blocked.push(message.text());
    }
  });
  const { phones, contexts } = await startGame(browser, host, names);
  const [anna, bo, cissi, dan, eva] = phones;
  const rows = host.getByRole('listitem');
  let first: { gained: number; total: number }[] = [];
  let second: typeof first = [];

  await test.step('the question is read before the options appear', async () => {
    for (const page of [host, anna]) {
      await expect(heading(page)).toHaveText('Which are capitals?');
      await expect(page.getByText('You can answer soon…').first()).toBeVisible();
      await expect(page.locator('app-answers-coming app-timeline')).toBeVisible();
    }
    const shown = Date.now();
    await expect(anna.getByRole('button', { name: /Oslo/ })).toHaveCount(0);
    await expect(anna.getByRole('timer')).toHaveCount(0);
    await expect(host.getByRole('button', { name: 'End question now' })).toHaveCount(0);
    const before = [await at(host), await at(anna)];
    // An impatient tap on Eva's phone, the moment that the options are there.
    await eva.evaluate(() => {
      new MutationObserver((_, observer) => {
        const option = document.querySelector<HTMLButtonElement>('button.answer');
        if (option) {
          observer.disconnect();
          option.click();
          document.body.dataset['tapped'] = 'yes';
        }
      }).observe(document.body, { subtree: true, childList: true });
    });

    await expect(anna.getByRole('button', { name: /Oslo/ })).toBeVisible();
    // About 3 s, of which some had passed when it was first seen here.
    expect(Date.now() - shown).toBeGreaterThan(1500);
    await expect(anna.getByRole('timer')).toBeVisible();
    await expect(host.getByRole('button', { name: 'End question now' })).toBeVisible();
    for (const page of [host, anna]) {
      await expect(page.locator('app-answers-coming')).toHaveCount(0);
    }
    // Nothing moved.
    expect([await at(host), await at(anna)]).toEqual(before);
    // The tap picked nothing, and the option looks as ready as it did.
    await expect(eva.locator('body')).toHaveAttribute('data-tapped', 'yes');
    const tapped = eva.getByRole('button', { name: /Oslo/ });
    await expect(tapped).toHaveAttribute('aria-pressed', 'false');
    await expect(tapped).toHaveAttribute('aria-disabled', 'false');
  });

  await test.step('several answers are picked and sent', async () => {
    for (const page of [host, ...phones]) {
      await expect(heading(page)).toHaveText('Which are capitals?');
    }
    await read(...phones);
    await anna.getByRole('button', { name: /Oslo/ }).click();
    await anna.getByRole('button', { name: /Stockholm/ }).click();
    await anna.getByRole('button', { name: 'Send 2 answers' }).click();
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
    await expect(host.getByText('1 of 5', { exact: true })).toBeVisible();

    await anna.reload();
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();

    // Not all of the right ones, which is as wrong as a wrong one.
    await cissi.getByRole('button', { name: /Oslo/ }).click();
    await cissi.getByRole('button', { name: 'Send 1 answer' }).click();
    await expect(host.getByText('2 of 5', { exact: true })).toBeVisible();

    // A reload before answering, by the player and by the host, loses nothing.
    await host.reload();
    await expect(host.getByText('2 of 5', { exact: true })).toBeVisible();
    await bo.reload();
    // Bo answers 3 s or more after the question opened, as the countdown of its 30 s shows.
    await expect(bo.getByRole('timer', { name: /^(2[0-7]|1\d) seconds left$/ })).toBeVisible({
      timeout: 15_000,
    });
    // Loaded anew, so the options have just appeared here.
    await read(bo);
    await bo.getByRole('button', { name: /Oslo/ }).click();
    await bo.getByRole('button', { name: /Stockholm/ }).click();
    await bo.getByRole('button', { name: 'Send 2 answers' }).click();
    await expect(host.getByText('3 of 5', { exact: true })).toBeVisible();
  });

  await test.step('right, wrong and missing answers, and faster ones score more', async () => {
    await host.getByRole('button', { name: 'End question now' }).click();
    await expect(host.getByText('Correct answer').filter({ visible: true })).toHaveCount(2);
    await expect(heading(anna)).toHaveText('Correct!');
    await expect(heading(bo)).toHaveText('Correct!');
    await expect(heading(cissi)).toHaveText('Wrong answer');
    await expect(cissi.getByText('Correct answers')).toBeVisible();
    await expect(heading(dan)).toHaveText('Tiden tog slut');
    await expect(heading(eva)).toHaveText('Time’s up');

    first = await Promise.all(phones.map(score));
    const [fast, slow, ...others] = first;
    // Half of the points for being right, the rest by the time left.
    expect(fast.gained).toBeLessThanOrEqual(1000);
    expect(fast.gained).toBeGreaterThan(slow.gained);
    expect(slow.gained).toBeLessThanOrEqual(950);
    expect(slow.gained).toBeGreaterThanOrEqual(500);
    expect(others.map(({ gained }) => gained)).toEqual([0, 0, 0]);
    expect(first.map(({ total }) => total)).toEqual(first.map(({ gained }) => gained));
    await expect(place(anna)).toHaveText('1');
    await expect(place(bo)).toHaveText('2');

    await host.getByRole('button', { name: 'Show the leaderboard' }).click();
    await expectBoard(host, first);
  });

  await test.step('true or false takes one press, and closes when all have answered', async () => {
    await host.getByRole('button', { name: 'Next question' }).click();
    await read(...phones);
    await anna.getByRole('button', { name: /True/ }).click();
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
    for (const phone of [bo, cissi, eva]) {
      await phone.getByRole('button', { name: /False/ }).click();
    }
    await expect(host.getByText('4 of 5', { exact: true })).toBeVisible();
    await dan.getByRole('button', { name: /Falskt/ }).click();

    // No one presses anything more.
    await expect(host.getByText('Correct answer').filter({ visible: true })).toHaveCount(1);
    await expect(heading(anna)).toHaveText('Correct!');
    for (const phone of [bo, cissi, eva]) {
      await expect(heading(phone)).toHaveText('Wrong answer');
    }
    await expect(heading(dan)).toHaveText('Fel svar');

    second = await Promise.all(phones.map(score));
    expect(second[0].gained).toBeGreaterThanOrEqual(500);
    expect(second[0].gained).toBeLessThanOrEqual(1000);
    expect(second.slice(1).map(({ gained }) => gained)).toEqual([0, 0, 0, 0]);
    expect(second.map(({ total }) => total)).toEqual(
      second.map(({ gained }, index) => first[index].total + gained),
    );

    await host.getByRole('button', { name: 'Show the leaderboard' }).click();
    await expectBoard(host, second);
  });

  await test.step('pick one takes one press, and two who score the same share a place', async () => {
    await host.getByRole('button', { name: 'Next question' }).click();
    for (const phone of phones) {
      await expect(heading(phone)).toHaveText('Where is Oslo?');
    }
    await read(...phones);
    await cissi.getByRole('button', { name: /Norway/ }).click();
    await expect(cissi.getByText('Your answer has arrived.')).toBeVisible();
    await dan.getByRole('button', { name: /Norway/ }).click();
    await expect(host.getByText('2 of 5', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'End question now' }).click();
    await expect(heading(cissi)).toHaveText('Correct!');
    await expect(heading(dan)).toHaveText('Rätt!');
    for (const phone of [anna, bo, eva]) {
      await expect(heading(phone)).toHaveText('Time’s up');
    }

    const third = await Promise.all(phones.map(score));
    expect(third.map(({ gained }) => gained)).toEqual([0, 0, 1, 1, 0]);
    expect(third.map(({ total }) => total)).toEqual(
      third.map(({ gained }, index) => second[index].total + gained),
    );
    await expect(place(cissi)).toHaveText('3');
    await expect(place(dan)).toHaveText('3');
  });

  await test.step('the final result', async () => {
    const totals = [second[0].total, second[1].total, 1, 1, 0];
    await host.getByRole('button', { name: 'Show the final result' }).click();
    await expect(heading(host)).toHaveText('Congratulations, Anna!');
    // The podium, then the others: names, points and the places of those who have points.
    await expect(rows.locator('.verbatim')).toHaveText(names);
    await expect(rows.locator('.soft')).toHaveText(
      // The whole text: "0 points" is also the end of "950 points".
      totals.map((total) => new RegExp(`^\\s*${written(total)} points?\\s*$`)),
    );
    // Also Dan, who shares third place after the podium, has its medal.
    await expect(rows.locator('app-medal svg text')).toHaveText(['1', '2', '3', '3']);
    await expect(heading(anna)).toHaveText('You won!');
    await expect(heading(bo)).toHaveText('You came 2nd!');
    await expect(heading(cissi)).toHaveText('You came 3rd!');
    await expect(heading(dan)).toHaveText('Du kom på 3:e plats!');
    // Without points there is no place to speak of.
    await expect(heading(eva)).toHaveText('The game is over');
    await anna.reload();
    await expect(heading(anna)).toHaveText('You won!');
    await host.getByRole('link', { name: 'Your quizzes' }).click();
    await expect(host).toHaveURL(/\/quizzes$/);
  });

  expect(blocked).toEqual([]);
  for (const context of contexts) {
    await context.close();
  }
});

test('an answer survives a reload, and no press counts for a question that was not seen', async ({
  browser,
  page: host,
}) => {
  const { phones, contexts } = await startGame(browser, host);
  const [anna] = phones;
  // Stands between the phone and the server, to keep states from it: going offline does not in
  // every browser. It takes effect with the next connection, after the reload.
  let held = false;
  let drop = () => {};
  await anna.routeWebSocket(/./, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      if (!held) {
        socket.send(message);
      }
    });
    drop = () => void socket.close();
  });

  await test.step('an answer on its way is sent again after a reload', async () => {
    // The request gets no response: the page has only what it kept.
    await anna.route('**/answers', () => undefined);
    await read(anna);
    await anna.getByRole('button', { name: /Oslo/ }).click();
    const sent = anna.waitForRequest('**/answers');
    await anna.getByRole('button', { name: 'Send 1 answer' }).click();
    await sent;
    await anna.unrouteAll({ behavior: 'ignoreErrors' });
    await anna.reload();
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
    await expect(host.getByText('1 of 2', { exact: true })).toBeVisible();
  });

  await test.step('a phone that missed a result takes no press at once', async () => {
    // Presses the first option the moment that the next question shows.
    await anna.evaluate(() => {
      new MutationObserver((_, observer) => {
        const shown = document.querySelector('h1')?.textContent?.includes('Vänern');
        const option = document.querySelector<HTMLButtonElement>('button.answer');
        if (shown && option) {
          observer.disconnect();
          option.click();
          document.body.dataset['pressed'] = 'yes';
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    held = true;
    await host.getByRole('button', { name: 'End question now' }).click();
    await host.getByRole('button', { name: 'Show the leaderboard' }).click();
    await host.getByRole('button', { name: 'Next question' }).click();
    await expect(heading(host)).toHaveText('Vänern is the larger lake.');
    // Not before the options are there: a phone that is back in time to read them needs no guard.
    await expect(host.getByRole('button', { name: 'End question now' })).toBeVisible();
    // A new connection is told where the game is now, and nothing of what was in between.
    held = false;
    drop();
    await expect(anna.locator('body')).toHaveAttribute('data-pressed', 'yes');

    const option = anna.getByRole('button', { name: /True/ });
    await expect(option).toHaveAttribute('aria-disabled', 'false');
    await expect(option).toHaveAttribute('aria-pressed', 'false');
    await expect(host.getByText('0 of 2', { exact: true })).toBeVisible();
    await read(anna);
    await option.click();
    await expect(anna.getByText('Your answer has arrived.')).toBeVisible();
  });

  for (const context of contexts) {
    await context.close();
  }
});
