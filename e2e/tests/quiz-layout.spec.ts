import { randomUUID } from 'node:crypto';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { test } from '../host';

/** What only a real browser can tell: what is in view, what lies over what, and large text. */

const MULTIPLE = '0d7835a3-52f2-4291-9a76-09498e903d3f';
const PHONE = { width: 320, height: 568 };

let quiz: { id: string; title: string };

/** A long quiz of this run's own, so that the page has to scroll. */
async function createQuiz(request: APIRequestContext): Promise<void> {
  const title = `E2E Layout ${randomUUID()}`;
  const created = await request.post('/api/quizzes', { data: { title } });
  expect(created.status()).toBe(201);
  let { id, version } = await created.json();
  quiz = { id, title };
  for (let number = 1; number <= 6; number++) {
    const added = await request.post(`/api/quizzes/${id}/questions?version=${version}`, {
      data: {
        id: randomUUID(),
        typeId: MULTIPLE,
        timeLimitSeconds: 20,
        readingTimeSeconds: 3,
        maxPoints: 1000,
        content: [{ text: `Fråga nummer ${number}: vilka städer ligger i Sverige?` }],
        input: {
          options: ['Göteborg', 'Oslo', 'Örebro', 'Köpenhamn'].map((text, i) => ({
            id: 'abcd'[i],
            text,
          })),
        },
        scoring: { correct: ['a', 'c'] },
      },
    });
    expect(added.ok()).toBe(true);
    ({ version } = await added.json());
  }
}

test.beforeEach(async ({ request }) => {
  await createQuiz(request);
});

test.afterEach(async ({ request }) => {
  const stored = await request.get(`/api/quizzes/${quiz.id}`);
  const { version } = await stored.json();
  const deleted = await request.delete(`/api/quizzes/${quiz.id}?version=${version}`);
  expect(deleted.status()).toBe(204);
});

/** The browser's own setting, which also moves the breakpoints, unlike a style on the page. */
async function largeText(page: Page): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send('Page.enable');
  await session.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
}

/** How many lines the element's own text takes. */
function lines(element: Locator): Promise<number> {
  return element.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents([...node.childNodes].find((child) => child.textContent?.trim())!);
    return new Set([...range.getClientRects()].map((box) => box.top)).size;
  });
}

/** Whether all of it is in the window and nothing lies over its middle. */
async function uncovered(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return (
      box.top >= 0 &&
      box.bottom <= window.innerHeight &&
      box.left >= 0 &&
      box.right <= window.innerWidth &&
      element.contains(hit)
    );
  });
}

/** The buttons, links and fields that another one lies over, and what reaches outside. */
async function faults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll('main :is(a, button, input, select, textarea)')]
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1);
    const name = (element: Element) =>
      element.getAttribute('aria-label') ?? (element.textContent?.trim() || element.id);
    const found: string[] = [];
    controls.forEach(({ element, box }, i) => {
      // Text that does not fit in a button spills over its neighbour.
      if (element.tagName === 'BUTTON' && element.scrollWidth > element.clientWidth + 1) {
        found.push(`spills: ${name(element)}`);
      }
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) {
        found.push(`outside: ${name(element)}`);
      }
      for (const other of controls.slice(i + 1)) {
        const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left);
        const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top);
        if (across > 0.5 && down > 0.5) {
          found.push(`overlap: ${name(element)} and ${name(other.element)}`);
        }
      }
    });
    return found;
  });
}

for (const viewport of [PHONE, { width: 1280, height: 720 }]) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('a moved question stays in view with its button focused, under no message', async ({
      page,
    }) => {
      await page.goto(`/quizzes/${quiz.id}`);
      const status = page.getByRole('status');
      // Down and then up, from the middle of the quiz, with the button at either edge of the view.
      for (const [name, edge, number] of [
        ['Move down question 3', 'end', 4],
        ['Move up question 4', 'start', 3],
      ] as const) {
        const button = page.getByRole('button', { name, exact: true });
        await button.evaluate((element, block) => element.scrollIntoView({ block }), edge);
        await button.press('Enter');

        await expect(status).toHaveText(`The question is now number ${number}.`);
        const pressed = page.getByRole('button', {
          name: name.replace(/\d$/, String(number)),
          exact: true,
        });
        await expect(pressed).toBeFocused();
        expect(await uncovered(pressed)).toBe(true);
        expect(await uncovered(status)).toBe(true);
      }
    });

    test('"Add question" is in reach without scrolling', async ({ page }) => {
      await page.goto(`/quizzes/${quiz.id}`);
      const add = page.getByRole('button', { name: 'Add question' });

      await expect(add).toHaveCount(1);
      await expect(add).toBeVisible();
      expect(await uncovered(add)).toBe(true);
    });
  });
}

test('on a phone, "Rename" and "Delete" share a line', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/quizzes');
  const rename = page.getByRole('button', { name: `Rename “${quiz.title}”` });
  const remove = page.getByRole('button', { name: `Delete “${quiz.title}”` });

  await expect(rename).toBeVisible();
  expect((await remove.boundingBox())!.y).toBe((await rename.boundingBox())!.y);
});

test('on a phone, the four actions of a question share a line', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto(`/quizzes/${quiz.id}`);
  const names = ['Move up', 'Move down', 'Edit', 'Delete'].map((what) => `${what} question 1`);
  await expect(page.getByRole('button', { name: names[0] })).toBeVisible();

  const tops = await Promise.all(
    names.map(async (name) => (await page.getByRole('button', { name }).boundingBox())!.y),
  );
  expect(new Set(tops).size).toBe(1);
});

test.describe('with text twice as large at 320 px', () => {
  test.use({ viewport: PHONE });

  test.beforeEach(async ({ page }) => largeText(page));

  test('no control lies over another or outside the screen', async ({ page }) => {
    await page.goto('/quizzes');
    await expect(page.getByRole('link', { name: quiz.title })).toBeVisible();
    expect(await faults(page)).toEqual([]);

    await page.goto(`/quizzes/${quiz.id}`);
    await expect(page.getByRole('button', { name: 'Edit question 1' })).toBeVisible();
    expect(await faults(page)).toEqual([]);

    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await expect(page.getByLabel('Answer 1', { exact: true })).toBeVisible();
    expect(await faults(page)).toEqual([]);
  });
});

/** How far the list of questions is scrolled, whichever box does the scrolling. */
function scrolled(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document.querySelector('.body')!.scrollTop + document.querySelector('.content')!.scrollTop,
  );
}

async function openQuiz(page: Page): Promise<void> {
  await page.goto(`/quizzes/${quiz.id}`);
  await expect(page.getByRole('button', { name: 'Edit question 6' })).toBeAttached();
}

for (const viewport of [PHONE, { width: 1280, height: 720 }]) {
  test.describe(`scrolling at ${viewport.width} px`, () => {
    test.use({ viewport });

    test('stops at the end of the quiz, with the app still on the screen', async ({ page }) => {
      await openQuiz(page);

      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      for (let turn = 0; turn < 5; turn++) {
        await page.mouse.wheel(0, 3000);
        await page.waitForTimeout(100);
      }

      const document = await page.evaluate(() => ({
        height: window.document.documentElement.scrollHeight,
        scrolled: window.scrollY,
      }));
      expect(document).toEqual({ height: viewport.height, scrolled: 0 });
      expect(await uncovered(page.getByRole('button', { name: 'Edit question 6' }))).toBe(true);
    });

    for (const how of ['load', 'reload']) {
      test(`answers the keys at once after a ${how}`, async ({ page }) => {
        await openQuiz(page);
        if (how === 'reload') {
          await page.reload();
          await expect(page.getByRole('button', { name: 'Edit question 6' })).toBeAttached();
        }

        await page.keyboard.press('PageDown');
        await expect.poll(() => scrolled(page)).toBeGreaterThan(200);
        await page.keyboard.press('End');
        await expect
          .poll(() => uncovered(page.getByRole('button', { name: 'Edit question 6' })))
          .toBe(true);
        await page.keyboard.press('Home');
        await expect.poll(() => scrolled(page)).toBe(0);
        await page.keyboard.press('ArrowDown');
        await expect.poll(() => scrolled(page)).toBeGreaterThan(0);
        await page.keyboard.press('Space');
        await expect.poll(() => scrolled(page)).toBeGreaterThan(200);
      });
    }

    test('answers the wheel over the bars', async ({ page }) => {
      await openQuiz(page);
      const bars = viewport === PHONE ? ['.foot'] : ['.topbar'];
      for (const bar of bars) {
        const before = await scrolled(page);
        await page.locator(bar).hover();
        await page.mouse.wheel(0, 300);
        await expect.poll(() => scrolled(page)).toBeGreaterThan(before);
      }
    });
  });
}

test.describe('when the room for the content changes', () => {
  /** The "Down" button of question 2, focused at the lower edge of what is shown. */
  async function focusAtTheEdge(page: Page): Promise<Locator> {
    await openQuiz(page);
    const button = page.getByRole('button', { name: 'Move down question 2' });
    await button.evaluate((element) => {
      element.scrollIntoView({ block: 'end' });
      (element as HTMLElement).focus({ preventScroll: true });
    });
    return button;
  }

  test('a focused control that would be lost from sight is brought back', async ({ page }) => {
    const button = await focusAtTheEdge(page);
    expect(await uncovered(button)).toBe(true);

    await page.setViewportSize({ width: 1280, height: 640 });

    await expect.poll(() => uncovered(button)).toBe(true);
  });

  for (const change of ['a smaller window', 'a message that comes and goes']) {
    test(`a page scrolled away from the focused control stays put with ${change}`, async ({
      page,
    }) => {
      let answer: () => void = () => {};
      const answered = new Promise<void>((resolve) => (answer = resolve));
      await page.route('**/question-order*', async (route) => {
        await answered;
        await route.fulfill({ status: 500, body: '' });
      });
      const button = await focusAtTheEdge(page);
      if (change !== 'a smaller window') {
        await button.press('Enter');
        await expect(page.getByRole('status')).toHaveText('Saving…');
      }
      await page.mouse.move(640, 360);
      await page.mouse.wheel(0, 1500);
      await expect.poll(() => uncovered(button)).toBe(false);
      await page.waitForTimeout(300);
      // Where the text on the screen is: the browser may move the scroll position to keep it there.
      const shown = page.getByRole('heading', { name: /Fråga nummer 6:/ });
      const top = async () => (await shown.boundingBox())!.y;
      const before = await top();

      if (change === 'a smaller window') {
        await page.setViewportSize({ width: 1280, height: 660 });
      } else {
        // "Saving…" gives way to what went wrong.
        answer();
        await expect(page.getByRole('alert')).toBeVisible();
      }
      await page.waitForTimeout(300);

      expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    });
  }
});

test('the place in the quiz is kept when the layout changes', async ({ page }) => {
  const wide = { width: 1280, height: 720 };
  await page.setViewportSize(wide);
  await openQuiz(page);
  const fifth = page.getByRole('heading', { name: /Fråga nummer 5:/ });
  // The app notes the place at the scroll event, which comes with the next frame. A window that
  // changes before that finds no place: by script it can, by hand hardly.
  await fifth.evaluate((element) => {
    element.scrollIntoView({ block: 'start' });
    return new Promise(requestAnimationFrame);
  });
  const inSight = () => uncovered(fifth);
  await expect.poll(inSight).toBe(true);

  // Narrow and then low, as after zooming in: there the whole page scrolls, not only the content.
  for (const viewport of [PHONE, wide, { width: 640, height: 360 }, wide]) {
    await page.setViewportSize(viewport);
    await expect.poll(inSight).toBe(true);
    // And still there once the browser is done.
    await page.waitForTimeout(200);
    expect(await inSight()).toBe(true);
  }
});

for (const viewport of [PHONE, { width: 568, height: 320 }]) {
  test.describe(`with text twice as large at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    test.beforeEach(async ({ page }) => largeText(page));

    test('the bottom bar leaves most of the screen to the content', async ({ page }) => {
      await openQuiz(page);
      const down = page.getByRole('button', { name: 'Move down question 2' });
      await down.click();
      await expect(page.getByRole('status')).toHaveText('The question is now number 3.');

      const bar = (await page.locator('.foot').boundingBox())!;
      expect(bar.height).toBeLessThanOrEqual(viewport.height * 0.4);
      await expect
        .poll(() => uncovered(page.getByRole('button', { name: 'Move down question 3' })))
        .toBe(true);
      expect(await uncovered(page.getByRole('button', { name: 'Add question' }))).toBe(true);
    });
  });
}

test('with text twice as large, the name of the app stays in one piece', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await largeText(page);
  for (const url of ['/', '/quizzes']) {
    await page.goto(url);
    expect(await lines(page.locator('.wordmark')), url).toBe(1);
  }
});

test('with text twice as large, "Rename" does not squeeze the title of the quiz', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await largeText(page);
  await openQuiz(page);

  const box = (await page.locator('h1').boundingBox())!;
  expect(box.width).toBeGreaterThan(PHONE.width * 0.75);
});

test.describe('a message is where the user is looking', () => {
  test.use({ viewport: PHONE });

  for (const what of ['move', 'delete']) {
    test(`an outage during a ${what} far down a long quiz is told there`, async ({ page }) => {
      await openQuiz(page);
      if (what === 'delete') {
        await page.getByRole('button', { name: 'Delete question 6' }).click();
      }
      await page.context().setOffline(true);

      const name = what === 'move' ? 'Move up question 6' : 'Yes, delete the question';
      await page.getByRole('button', { name }).click();

      const alert = page.locator('.foot').getByRole('alert');
      await expect(alert).toContainText('No answer from the server');
      await expect.poll(() => uncovered(alert)).toBe(true);
      const load = page.getByRole('button', { name: 'Load the latest version' });
      expect(await uncovered(load)).toBe(true);
      expect(await uncovered(page.getByRole('button', { name: 'Add question' }))).toBe(true);
    });
  }

  test('a button that cannot be used says why where it is pressed', async ({ page }) => {
    await openQuiz(page);
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    // The form takes the focus once it is in the page. Until then the page is still moving, and a
    // forced click, which does not wait, can miss.
    await expect(page.locator('.draft form :is(input, textarea, select)').first()).toBeFocused();

    // Playwright takes aria-disabled for disabled and would wait; a user just presses.
    await page.getByRole('button', { name: 'Delete question 6' }).click({ force: true });

    const status = page.getByRole('status');
    await expect(status).toContainText('Save or cancel question 1');
    expect(await uncovered(status)).toBe(true);
  });

  test('what a save refuses is in sight, not only the field', async ({ page }) => {
    await openQuiz(page);
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    for (const number of [1, 3]) {
      await page.getByLabel(`Answer ${number} is correct`).uncheck();
    }

    await page.getByRole('button', { name: 'Save question' }).click();

    await expect(page.getByLabel('Answer 1 is correct')).toBeFocused();
    const message = page.getByRole('alert').filter({ hasText: 'Mark at least 1 as correct.' });
    await expect.poll(() => uncovered(message)).toBe(true);
    expect(await uncovered(page.getByLabel('Answer 1 is correct'))).toBe(true);
  });

  test('an outage on save leaves the pressed button in sight', async ({ page }) => {
    await openQuiz(page);
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await page.getByLabel('Points', { exact: true }).fill('5');
    await page.context().setOffline(true);
    const save = page.getByRole('button', { name: 'Save question' });
    await save.evaluate((element) => element.scrollIntoView({ block: 'end' }));

    await save.press('Enter');

    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect.poll(() => uncovered(save)).toBe(true);
    await page.context().setOffline(false);
  });

  test('what went wrong is in sight after a click on Save', async ({ page }) => {
    await openQuiz(page);
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await page.getByLabel('Question', { exact: true }).fill('Vilken stad?');
    await page.context().setOffline(true);
    const save = page.getByRole('button', { name: 'Save question' });
    await save.evaluate((element) => element.scrollIntoView({ block: 'end' }));

    // A mouse or a finger leaves the focus in the field, far above.
    await save.click();

    const alert = page.getByRole('alert').filter({ hasText: 'No answer from the server' });
    await expect.poll(() => uncovered(alert)).toBe(true);
    expect(await uncovered(save)).toBe(true);
    await page.context().setOffline(false);
  });

  test("an answer's error stands with its answer, above the line under it", async ({ page }) => {
    await openQuiz(page);
    await page.getByRole('button', { name: 'Edit question 1' }).click();
    await page.getByLabel('Answer 1', { exact: true }).fill('');
    await page.getByRole('button', { name: 'Save question' }).click();

    const answer = page.locator('.option').first();
    const error = answer.getByText('This field is required.');
    await expect(error).toBeVisible();
    const line = await answer.evaluate((element) => ({
      width: getComputedStyle(element).borderBottomWidth,
      at: element.getBoundingClientRect().bottom,
    }));
    expect(line.width).toBe('1px');
    const box = (await error.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(line.at);
  });
});

for (const width of [360, 375]) {
  test(`at ${width} px, "Rename" stands under a title that stays whole`, async ({
    page,
    request,
  }) => {
    // As wide as a title can be that still has one line: "Rename" does not fit beside it.
    const title = `E2E Kväll ${randomUUID().slice(0, 6)}`;
    const { version } = await (await request.get(`/api/quizzes/${quiz.id}`)).json();
    const renamed = await request.patch(`/api/quizzes/${quiz.id}?version=${version}`, {
      data: { title },
    });
    expect(renamed.ok()).toBe(true);
    quiz.title = title;
    await page.setViewportSize({ width, height: 700 });
    await openQuiz(page);

    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveText(title);
    expect(await lines(heading)).toBe(1);
    const above = (await heading.boundingBox())!;
    const below = (await page.getByRole('button', { name: 'Rename' }).boundingBox())!;
    expect(below.y).toBeGreaterThanOrEqual(above.y + above.height);
  });
}

test('a click on Cancel counts although the title error would move the button', async ({
  page,
}) => {
  await openQuiz(page);
  await page.getByRole('button', { name: 'Rename' }).click();
  // Too long, which is told when the field is left; an empty one only when it is sent.
  await page.getByLabel('New title').fill('x'.repeat(101));

  // Near the upper edge, which the error moves past the pointer.
  await page
    .getByRole('button', { name: 'Cancel' })
    .click({ delay: 200, position: { x: 30, y: 4 } });

  await expect(page.getByLabel('New title')).toHaveCount(0);
});

test('a page scrolled away while a move is saved stays put', async ({ page }) => {
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/question-order*', async (route) => {
    await answered;
    await route.continue();
  });
  await openQuiz(page);
  const button = page.getByRole('button', { name: 'Move down question 1' });
  await button.press('Enter');
  await expect(page.getByRole('status')).toHaveText('Saving…');
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, 1500);
  await expect.poll(() => uncovered(button)).toBe(false);
  await page.waitForTimeout(300);
  const shown = page.getByRole('heading', { name: /Fråga nummer 6:/ });
  const top = async () => (await shown.boundingBox())!.y;
  const before = await top();

  answer();
  await expect(page.getByRole('status')).toHaveText('The question is now number 2.');
  await page.waitForTimeout(300);

  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test.describe('keys with nothing focused', () => {
  test.beforeEach(async ({ page }) => openQuiz(page));

  test('leave what is pressed with Ctrl alone, but for Home and End', async ({ page }) => {
    for (const key of ['Control+ArrowDown', 'Control+PageDown', 'Control+Space']) {
      await page.keyboard.press(key);
    }
    await page.waitForTimeout(300);
    expect(await scrolled(page)).toBe(0);

    await page.keyboard.press('Control+End');
    await expect.poll(() => scrolled(page)).toBeGreaterThan(200);
    await page.keyboard.press('Control+Home');
    await expect.poll(() => scrolled(page)).toBe(0);
  });

  test('leave Shift to the selection of text', async ({ page }) => {
    // Text that takes no focus, so that the keys meet nothing.
    await page.getByText('Göteborg').first().dblclick();
    const selected = () => page.evaluate(() => window.getSelection()!.toString().length);
    const before = await selected();

    await page.keyboard.press('Shift+ArrowDown');

    await expect.poll(selected).toBeGreaterThan(before);
    expect(await scrolled(page)).toBe(0);
  });
});

test.describe('with a long message and text twice as large', () => {
  test.use({ viewport: PHONE });
  test.beforeEach(async ({ page }) => largeText(page));

  test('the way on is in sight and the keys scroll the bar', async ({ page }) => {
    await openQuiz(page);
    const down = page.getByRole('button', { name: 'Move down question 2' });
    await down.scrollIntoViewIfNeeded();
    await page.context().setOffline(true);
    await down.click();

    const load = page.getByRole('button', { name: 'Load the latest version' });
    await expect.poll(() => uncovered(load)).toBe(true);
    expect(await uncovered(page.getByRole('button', { name: 'Add question' }))).toBe(true);

    const bar = page.locator('.foot');
    const at = () => bar.evaluate((element) => element.scrollTop);
    const before = await scrolled(page);
    await load.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(at).toBeGreaterThan(0);
    await page.keyboard.press('ArrowUp');
    await expect.poll(at).toBe(0);
    expect(await scrolled(page)).toBe(before);
    await page.context().setOffline(false);
  });
});

test.describe('typing in the form', () => {
  test.beforeEach(async ({ page }) => {
    await openQuiz(page);
    await page.getByRole('button', { name: 'Edit question 1' }).click();
  });

  for (const value of ['2,5', '20.5']) {
    test(`"${value}" stays as typed and asks for a whole number`, async ({ page }) => {
      const time = page.getByLabel('Time limit in seconds');
      await time.fill('');
      await time.pressSequentially(value);
      await page.getByRole('button', { name: 'Save question' }).click();

      await expect(time).toHaveValue(value);
      await expect(time).toHaveAttribute('inputmode', 'numeric');
      await expect(page.getByRole('alert')).toContainText('Enter a whole number');
    });
  }

  test('one click works on a button that the field error would have moved', async ({ page }) => {
    // All of the form on the screen and nothing scrolled, so that the browser cannot make up for
    // the content that the error pushes down.
    await page.setViewportSize({ width: 1280, height: 2000 });
    await page.locator('.content').evaluate((content) => (content.scrollTop = 0));
    const answers = page.locator('.option');
    await page.getByLabel('Answer 2', { exact: true }).fill('');
    // Held as long as a person holds it, so that the page has time to move before the release.
    await page.getByRole('button', { name: 'Add answer' }).click({ delay: 200 });
    await expect(answers).toHaveCount(5);

    await page.getByLabel('Time limit in seconds').fill('');
    page.on('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: 'Cancel' }).click({ delay: 200 });
    await expect(page.getByLabel('Time limit in seconds')).toHaveCount(0);
  });
});
