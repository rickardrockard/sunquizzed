import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { sendButton } from '../answer';
import { test } from '../host';
import { expectJoined } from '../joined';

// ADR 0038: every kind of answer is chosen, can be changed, and is sent with the button.

const text = (id: string, value: string) => ({ id, block: 'text', text: value });
const area = (id: string, ...blocks: object[]) => ({ id, blocks });
const map = (more: object = {}) => ({
  id: 'm',
  block: 'map',
  view: { west: -20, south: -36, east: 53, north: 38 },
  layers: ['borders'],
  ...more,
});
const click = (id: string, blocks: string[], pick = 'one') => ({
  id,
  do: 'click',
  blocks,
  pick,
  right: [blocks[0]],
});

const cities = ['Oslo', 'Bergen', 'Stockholm'].map((city, i) => text(`b${i}`, city));
const ids = cities.map(({ id }) => id);

const press = (phone: Page, name: string) =>
  phone.locator('app-design-view').getByRole('button', { name }).click();
const field = (phone: Page) => phone.locator('app-design-field input');
const suggestion = (phone: Page, name: string) =>
  phone.locator('.d-suggestion').getByText(name, { exact: true }).click();
const box = async (phone: Page, selector: string) => (await phone.locator(selector).boundingBox())!;

const thing = (phone: Page, name: string) =>
  phone.locator('app-drag-board .thing:not(.room)', { hasText: name });
const aim = (phone: Page, place: string) =>
  phone.locator('app-drag-board .goal', { hasText: place }).locator('.aim');

/** A question: the rows below its text, what is asked, a first choice and another instead of it. */
interface Kind {
  kind: string;
  rows: object[][];
  asks: object[];
  choose: (phone: Page) => Promise<unknown>;
  change: (phone: Page) => Promise<unknown>;
  /** How it is sent, if not by a press on the button. */
  send?: (phone: Page) => Promise<unknown>;
}

const kinds: Kind[] = [
  {
    kind: 'pick one',
    rows: [[area('a', ...cities)]],
    asks: [click('k', ids)],
    choose: (phone) => press(phone, 'Bergen'),
    change: (phone) => press(phone, 'Oslo'),
  },
  {
    kind: 'true or false',
    rows: [[area('a', text('t', 'True'), text('f', 'False'))]],
    asks: [click('k', ['t', 'f'])],
    choose: (phone) => press(phone, 'False'),
    // With the keyboard alone.
    change: (phone) =>
      phone.locator('app-design-view').getByRole('button', { name: 'True' }).press('Enter'),
    send: (phone) => sendButton(phone).press('Enter'),
  },
  {
    kind: 'pick many',
    rows: [[area('a', ...cities)]],
    asks: [click('k', ids, 'many')],
    choose: (phone) => press(phone, 'Bergen'),
    change: async (phone) => {
      await press(phone, 'Bergen');
      await press(phone, 'Oslo');
    },
  },
  {
    kind: 'groups',
    rows: [[area('c', text('n', 'Norway'), text('s', 'Sweden'))], [area('a', ...cities)]],
    asks: [click('j', ['n', 's']), click('k', ids)],
    choose: async (phone) => {
      await press(phone, 'Sweden');
      await press(phone, 'Oslo');
    },
    change: (phone) => press(phone, 'Norway'),
  },
  {
    kind: 'typed',
    rows: [[area('a', { id: 'f', block: 'field' })]],
    asks: [{ id: 'k', do: 'type', blocks: ['f'], right: { texts: ['Oslo'] } }],
    choose: (phone) => field(phone).fill('Bergen'),
    change: (phone) => field(phone).fill('Oslo'),
    // Enter in a single field sends, as the button does.
    send: (phone) => field(phone).press('Enter'),
  },
  {
    kind: 'number',
    rows: [[area('a', { id: 'f', block: 'field', number: true })]],
    asks: [{ id: 'k', do: 'type', blocks: ['f'], right: { value: 8849, full: 1, none: 100 } }],
    choose: (phone) => field(phone).fill('8000'),
    change: (phone) => field(phone).fill('8849'),
  },
  {
    kind: 'list',
    rows: [[area('a', { id: 'f', block: 'field', list: ['Norway', 'Sweden'] })]],
    asks: [{ id: 'k', do: 'type', blocks: ['f'], right: { items: ['Norway'] } }],
    choose: async (phone) => {
      await field(phone).fill('Swe');
      await suggestion(phone, 'Sweden');
    },
    change: async (phone) => {
      await field(phone).fill('Nor');
      await suggestion(phone, 'Norway');
    },
  },
  {
    kind: 'pin on a map',
    rows: [[area('a', map())]],
    asks: [{ id: 'k', do: 'pin', blocks: ['m'], right: { area: 'EG' } }],
    choose: async (phone) => {
      await expect(phone.getByRole('button', { name: 'Closer' })).toBeVisible();
      // A map takes no press before it is drawn.
      await expect(async () => {
        const { x, y, width, height } = await box(phone, 'app-design-view app-map canvas');
        await phone.mouse.click(x + width * 0.55, y + height * 0.3);
        await expect(sendButton(phone)).toBeVisible({ timeout: 500 });
      }).toPass();
    },
    change: async (phone) => {
      const { x, y, width, height } = await box(phone, 'app-design-view app-map canvas');
      await phone.mouse.click(x + width * 0.25, y + height * 0.7);
    },
  },
  {
    kind: 'name on a map',
    rows: [[area('a', map({ marks: [{ area: 'EG' }] }))]],
    asks: [{ id: 'k', do: 'name', blocks: ['m'] }],
    choose: async (phone) => {
      await press(phone, 'Next');
      await phone.locator('app-suggest-field input').fill('Libya');
      await suggestion(phone, 'Libya');
    },
    change: async (phone) => {
      // A press on what is marked opens its name again.
      const { x, y, width, height } = await box(phone, 'app-design-view app-map canvas');
      await expect(async () => {
        await phone.mouse.click(x + width * 0.57, y + height * 0.17);
        await expect(phone.locator('app-suggest-field input')).toBeVisible({ timeout: 500 });
      }).toPass();
      await phone.locator('app-suggest-field input').fill('Egypt');
      await suggestion(phone, 'Egypt');
    },
  },
  {
    kind: 'place on a scale',
    rows: [
      [area('a', { id: 's', block: 'scale', min: 1960, max: 2010 })],
      [area('b', text('t', 'Moon landing'))],
    ],
    asks: [
      {
        id: 'k',
        do: 'place',
        blocks: ['t'],
        on: 's',
        rule: 'near',
        right: { values: { t: 1969 }, full: 0, none: 10 },
      },
    ],
    choose: async (phone) => {
      await expect(async () => {
        const line = await box(phone, 'app-scale-line .line');
        await phone.mouse.click(line.x + line.width / 2, line.y + line.height * 0.2);
        await expect(sendButton(phone)).toBeVisible({ timeout: 500 });
      }).toPass();
    },
    change: (phone) => phone.getByRole('button', { name: 'Higher' }).click(),
  },
  {
    kind: 'drag to a place',
    rows: [
      [
        area('l', text('n', 'Norway'), text('p', 'Portugal')),
        area('r', text('o', 'Oslo'), text('i', 'Lisbon')),
      ],
    ],
    asks: [{ id: 'k', do: 'drag', blocks: ['o', 'i'], to: ['n', 'p'], right: { o: 'n', i: 'p' } }],
    choose: async (phone) => {
      await thing(phone, 'Oslo').click();
      await aim(phone, 'Portugal').click();
      await thing(phone, 'Lisbon').click();
      await aim(phone, 'Norway').click();
    },
    // Oslo to where Lisbon is, and Lisbon to where Oslo was.
    change: async (phone) => {
      await phone
        .locator('app-drag-board .goal', { hasText: 'Portugal' })
        .locator('.slot > .thing:not(.room)')
        .click();
      await aim(phone, 'Norway').click();
      // Lisbon has gone back to where the things wait.
      await phone.locator('app-drag-board .pool .thing:not(.room)', { hasText: 'Lisbon' }).click();
      await aim(phone, 'Portugal').click();
    },
  },
];

let quiz: { id: string };

test.beforeEach(async ({ request }) => {
  const created = await request.post('/api/quizzes', { data: { title: `E2E ${randomUUID()}` } });
  expect(created.status()).toBe(201);
  quiz = await created.json();
});

test.afterEach(async ({ request }) => {
  const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

test('each kind of answer is chosen, changed and sent with the button, and counts unsent', async ({
  browser,
  request,
}) => {
  test.setTimeout(150_000);
  // The first kind comes once more at the end, where it is not sent.
  const questions = [...kinds, kinds[0]];
  for (const [index, { kind, rows, asks }] of questions.entries()) {
    const added = await request.post(`/api/quizzes/${quiz.id}/questions?version=${index + 1}`, {
      data: {
        id: randomUUID(),
        timeLimitSeconds: 90,
        readingTimeSeconds: 0,
        maxPoints: 1000,
        design: { rows: [[area('top', text('q', `The question: ${kind}`))], ...rows], asks },
      },
    });
    expect(added.status(), `${kind}: ${await added.text()}`).toBe(201);
  }
  const { pin, token } = await (
    await request.post('/api/games', { data: { quizId: quiz.id } })
  ).json();
  const advance = async (state: string, questionNumber: number) => {
    const response = await request.post(`/api/games/${pin}/advance`, {
      headers: { 'Game-Token': token },
      data: { state, questionNumber },
    });
    expect(response.status(), await response.text()).toBe(204);
  };
  const context = await browser.newContext({
    // The narrowest phone, where the longest words of the button have the least room.
    viewport: { width: 320, height: 568 },
    locale: 'en-US',
  });
  const phone = await context.newPage();
  const sent: unknown[] = [];
  phone.on('request', (r) => {
    if (r.url().endsWith('/answers')) sent.push(r.postDataJSON().answer);
  });
  const drafted = () =>
    phone.waitForResponse((r) => r.url().endsWith('/draft') && r.status() === 204);
  await phone.goto(`/play/${pin}`);
  await phone.getByLabel('Nickname').fill('Anna');
  await phone.getByRole('button', { name: 'Join', exact: true }).click();
  await expectJoined(phone, 'Anna');
  await advance('LOBBY', 0);

  for (const [index, { kind, choose, change, send }] of kinds.entries()) {
    await test.step(kind, async () => {
      await expect(phone.getByText(`The question: ${kind}`).first()).toBeVisible();
      // What has just appeared takes no press for a moment.
      await phone.waitForTimeout(500);
      const button = phone.locator('.bar .button.big');
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      const place = await button.boundingBox();
      const first = drafted();
      await choose(phone);
      const before = (await first).request().postDataJSON().answer;
      await change(phone);
      await expect(sendButton(phone)).toBeVisible();
      expect(sent).toHaveLength(index);
      // Nothing has moved under the finger that is about to send.
      expect(await button.boundingBox()).toEqual(place);
      // The only player's answer closes the question.
      await (send ? send(phone) : sendButton(phone).click());
      await expect.poll(() => sent.length).toBe(index + 1);
      expect(sent[index]).not.toEqual(before);
      await expect(button).toBeHidden();
      await advance('QUESTION_CLOSED', index + 1);
      await advance('LEADERBOARD', index + 1);
    });
  }

  await test.step('chosen and not sent', async () => {
    await expect(phone.getByText(`The question: ${kinds[0].kind}`).first()).toBeVisible();
    await phone.waitForTimeout(500);
    const kept = drafted();
    await press(phone, 'Oslo');
    await kept;
    await expect(phone.getByText('Not sent')).toBeVisible();
    await advance('QUESTION_OPEN', questions.length);
    await expect(phone.getByText('Not sent in time. The last choice that arrived counted')).toBeVisible();
    await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Correct!');
    expect(sent).toHaveLength(kinds.length);
  });
  await context.close();
});
