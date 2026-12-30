// Keycloak's own pages: that they look like the app, say what they should, hold still and lead back.
import { expect, test, type Page } from '@playwright/test';
import {
  account,
  deleteUsers,
  fillLogin,
  fillRegistration,
  loginError,
  loginUrl,
  newUser,
  refuseToTakeQuizzes,
} from '../login';

const base = new URL(process.env.BASE_URL!).origin;
const login = (language: 'en' | 'sv') => `${loginUrl(base)}?language=${language}`;
const loggedIn = (page: Page) => page.waitForURL(`${base}/`);

test.beforeAll(refuseToTakeQuizzes);

/** What the theme of a page sets, and how it shows in the name and the main button. */
async function look(page: Page, name: string, button: string) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(
    ([name, button]) => {
      const variables = getComputedStyle(document.documentElement);
      const of = (selector: string) => {
        const style = getComputedStyle(document.querySelector(selector)!);
        return [style.fontFamily, style.color, style.backgroundColor, style.borderRadius];
      };
      return {
        theme: [...variables]
          .filter((key) => key.startsWith('--') && !key.startsWith('--icon-'))
          .sort()
          .map((key) => {
            // The app's build writes the same values shorter.
            const value = variables.getPropertyValue(key).replace(/\s+/g, ' ');
            return `${key}: ${value.replaceAll("'", '"').replace(/\b0\./g, '.')}`;
          }),
        body: of('body'),
        name: of(name),
        button: of(button),
        fonts: [...document.fonts]
          .filter((font) => font.status === 'loaded')
          .map((font) => font.family.replaceAll('"', ''))
          .filter((family, i, all) => all.indexOf(family) === i)
          .sort(),
      };
    },
    [name, button],
  );
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the login page has the look of the app, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto(base);
    await expect(page.locator('.button.primary')).toBeVisible();
    const app = await look(page, '.wordmark', '.button.primary');

    const elsewhere: string[] = [];
    page.on('request', (sent) => {
      const url = new URL(sent.url());
      if (url.protocol.startsWith('http') && url.origin !== base) elsewhere.push(url.href);
    });
    await page.goto(login('en'));

    expect(await look(page, '#kc-header a', '#kc-login')).toEqual(app);
    expect(app.fonts).toEqual(['Atkinson Hyperlegible Next', 'Fraunces']);
    expect(elsewhere).toEqual([]);
  });
}

const words = {
  en: { title: 'Log in', register: 'Register', back: 'Back to Sunquizzed', wrong: 'Wrong' },
  sv: { title: 'Logga in', register: 'Registrera', back: 'Tillbaka till Sunquizzed', wrong: 'Fel' },
};

for (const language of ['en', 'sv'] as const) {
  test.describe(() => {
    test.use({ locale: language });

    test(`the pages speak as the app does and lead back to it, ${language}`, async ({ page }) => {
      const text = words[language];
      await page.goto(login(language));
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.title);
      await expect(page.getByRole('link', { name: text.register })).toBeVisible();
      await fillLogin(page, 'nobody-of-that-name', 'not the password');
      await expect(loginError(page)).toContainText(text.wrong);

      await page.getByRole('link', { name: text.back }).click();
      await loggedIn(page);
      expect(await account(page.request, base)).toBeNull();

      // An error page of Keycloak has the same ways back. It knows the language from the browser.
      await page.goto(
        `${base}/auth/realms/sunquizzed/protocol/openid-connect/auth?client_id=sunquizzed&redirect_uri=elsewhere`,
      );
      await expect(page.getByRole('link', { name: text.back })).toBeVisible();
      await page.getByRole('link', { name: 'Sunquizzed', exact: true }).click();
      await loggedIn(page);
    });
  });
}

// The stylesheet dresses Keycloak's markup by its class names, which an upgrade may change.
test("the theme still fits Keycloak's markup", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  /** Fails with the part that is missing or lost its look. */
  const fits = async (part: string, selector: string, look: Record<string, string>) => {
    const advice =
      `The theme no longer fits Keycloak's markup: ${part} (${selector}). ` +
      'Compare keycloak/themes/sunquizzed/login/resources/css/sunquizzed.css with the page, ' +
      'as after an upgrade of Keycloak.';
    await expect(page.locator(selector).first(), advice).toBeAttached();
    for (const [property, value] of Object.entries(look)) {
      await expect(page.locator(selector).first(), advice).toHaveCSS(property, value);
    }
  };

  await page.goto(login('en'));
  await fits('the column', '.pf-v5-c-login__container', { 'max-width': '480px' });
  await fits('the header of the card', '.pf-v5-c-login__main-header', { display: 'contents' });
  await fits('the card', '.pf-v5-c-login__main-body', {
    'border-top-left-radius': '24px',
    'border-top-width': '1px',
  });
  await fits('a field with its label', '.pf-v5-c-form__group', { 'flex-direction': 'column' });
  await fits('a password with its button', '.pf-v5-c-input-group', { display: 'flex' });
  await fits('the button that shows a password', '.pf-m-control', { 'min-width': '48px' });
  await fits('a checkbox', 'label.pf-v5-c-check', { 'min-height': '48px' });
  await fits('the main button', '.pf-m-primary', { 'min-height': '56px' });

  await fillLogin(page, 'nobody-of-that-name', 'not the password');
  await fits("a field's message", '.pf-v5-c-helper-text__item.pf-m-error', { display: 'flex' });
});

test('somebody else logs in under another name when Keycloak knows the last one', async ({
  context,
  page,
  request,
}) => {
  const first = newUser();
  const second = newUser();
  // What makes the app ask for the password although Keycloak knows the browser (ADR 0012).
  const askAgain = () =>
    context.addCookies([{ name: 'sunquizzed-ask', value: '1', url: `${base}/api/` }]);
  try {
    for (const user of [second, first]) {
      await context.clearCookies();
      await page.goto(login('en'));
      await fillRegistration(page, user.username, user.password);
      await loggedIn(page);
    }

    await askAgain();
    await page.goto(login('en'));
    await expect(page.locator('#kc-attempted-username')).toHaveValue(first.username);
    await page.getByRole('button', { name: 'Log in with another name' }).click();
    await fillLogin(page, second.username, second.password);
    await loggedIn(page);

    expect(await account(page.request, base)).toEqual({ username: second.username });
  } finally {
    await deleteUsers(request, first.username, second.username);
  }
});

test('a blocked name that Keycloak knows gets no second name field', async ({
  context,
  page,
  request,
}) => {
  const user = newUser();
  try {
    await page.goto(login('en'));
    await fillRegistration(page, user.username, user.password);
    await loggedIn(page);
    await context.addCookies([{ name: 'sunquizzed-ask', value: '1', url: `${base}/api/` }]);
    await page.goto(login('en'));

    // Enough wrong passwords for Keycloak to block the name for a while.
    for (let i = 0; i < 8 && !(await page.locator('#username').count()); i++) {
      await page.locator('#password').fill('not the password');
      await page.locator('#kc-login').click();
    }

    // The field is there, and what is typed in it would be ignored.
    await expect(page.locator('#username')).toBeAttached();
    await expect(page.locator('#username')).toBeHidden();
    await expect(page.getByLabel('Username', { exact: true })).toHaveCount(1);
    await expect(loginError(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Log in with another name' })).toBeVisible();
  } finally {
    await deleteUsers(request, user.username);
  }
});

test('without scripts one can register, and log in as somebody else', async ({
  browser,
  request,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false, locale: 'en-US' });
  const page = await context.newPage();
  const first = newUser();
  const second = newUser();
  // The app itself needs scripts, so the return to it is all that is waited for.
  const register = async (user: typeof first) => {
    await fillRegistration(page, user.username, user.password);
    await loggedIn(page);
  };
  try {
    await page.goto(login('en'));
    // Neither of these does anything without a script.
    await expect(page.locator('select')).toBeHidden();
    await expect(page.locator('#password-show-password')).toBeHidden();
    await register(first);

    await context.addCookies([{ name: 'sunquizzed-ask', value: '1', url: `${base}/api/` }]);
    await page.goto(login('en'));
    await expect(page.locator('#reset-login')).toBeHidden();
    await page.getByRole('link', { name: 'Log in with another name' }).click();
    await register(second);

    expect(await account(page.request, base)).toEqual({ username: second.username });
  } finally {
    await context.close();
    await deleteUsers(request, first.username, second.username);
  }
});

/** Where everything that can be pressed or typed in is. */
const places = (page: Page) =>
  page.locator('a, button, input:not([type=hidden]), select, label').evaluateAll((all) =>
    all
      .filter((element) => element.getClientRects().length)
      .map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const name = element.id || element.textContent?.trim();
        return `${element.tagName} ${name}: ${[x, y, width, height].map(Math.round)}`;
      }),
  );

/** Only the height of what is left and right of a text may change with the font. */
const vertical = (all: string[]) =>
  all.map((place) => place.replace(/: -?\d+,(-?\d+),\d+,/, ': $1,'));

for (const width of [320, 390, 1280]) {
  test(`nothing moves when the fonts come late, ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const language of ['en', 'sv'] as const) {
      for (const registration of [false, true]) {
        let release = () => {};
        const held = new Promise<void>((resolve) => (release = resolve));
        await page.route('**/*.woff2', async (route) => {
          await held;
          await route.continue();
        });
        await page.goto(login(language), { waitUntil: 'commit' });
        if (registration) await page.locator('#kc-registration a').click();
        await page.locator(registration ? '#password-confirm' : '#kc-registration a').waitFor();
        await page.waitForFunction(() => getComputedStyle(document.body).margin === '0px');
        const before = await places(page);

        release();
        await page.waitForFunction(() =>
          [...document.fonts].some((font) => font.status === 'loaded'),
        );
        await page.evaluate(() => document.fonts.ready);

        expect(vertical(await places(page))).toEqual(vertical(before));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await page.unroute('**/*.woff2');
      }
    }
  });

  test(`a short password is told without moving the next field, ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const language of ['en', 'sv'] as const) {
      await page.goto(login(language));
      await page.locator('#kc-registration a').click();
      await page.locator('#password-confirm').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.locator('#password').fill('short');
      const before = await places(page);

      // Leaving the field is what has it checked, as by a press on the next one.
      await page.locator('#password-confirm').click();

      await expect(page.locator('#input-error-container-password li')).toBeVisible();
      expect(await places(page)).toEqual(before);
    }
  });
}

/**
 * The buttons and links whose text does not fit in them. The text of an input cannot wrap, and its
 * box does not tell, so it is measured by itself.
 */
const cutOff = (page: Page) =>
  page.locator('input[type=submit], button, a').evaluateAll((all) =>
    all
      .filter((element) => element.getClientRects().length)
      .filter((element) => {
        if (!(element instanceof HTMLInputElement)) {
          return element.clientWidth > 0 && element.scrollWidth > element.clientWidth;
        }
        const style = getComputedStyle(element);
        const text = document.body.appendChild(document.createElement('span'));
        text.style.font = style.font;
        text.style.whiteSpace = 'nowrap';
        text.textContent = element.value;
        const needed = text.getBoundingClientRect().width;
        text.remove();
        const sides = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
        return needed > element.clientWidth - sides;
      })
      .map((element) => element.outerHTML),
  );

test('nothing is cut off on a narrow screen with large text', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 500 });
  for (const language of ['en', 'sv'] as const) {
    await page.goto(login(language));
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(await cutOff(page)).toEqual([]);
    await page.locator('#kc-registration a').click();
    await page.locator('#password-confirm').waitFor();
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect(await cutOff(page)).toEqual([]);
  }
});

test('everything that is pressed is large enough, and reached by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(login('sv'));
  const pressed = page.locator('a, button, input:not([type=hidden], [type=checkbox]), select');
  for (const element of await pressed.all()) {
    const box = (await element.boundingBox())!;
    expect(box.height, await element.evaluate((e) => e.outerHTML)).toBeGreaterThanOrEqual(48);
  }
  // The name, the fields, "show password", "remember me", the button and the two ways on.
  const focused: string[] = [];
  await page.locator('#username').focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    focused.push(
      await page.evaluate(
        () => document.activeElement!.id || document.activeElement!.textContent!.trim(),
      ),
    );
  }
  expect(focused).toEqual([
    'password',
    'password-show-password',
    'rememberMe',
    'kc-login',
    'Registrera',
    'back-to-app',
  ]);
});
