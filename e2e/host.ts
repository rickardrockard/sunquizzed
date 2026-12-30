// The logged-in host of the tests that write quizzes and open games. Each worker registers one of
// its own, and removes it and what it owns when it is done.
import { readFileSync } from 'node:fs';
import {
  expect,
  test as base,
  type BrowserContext,
  type APIRequestContext,
} from '@playwright/test';
import { deleteUsers, newUser, refuseToTakeQuizzes, register } from './login';

type State = Awaited<ReturnType<APIRequestContext['storageState']>>;

export const test = base.extend<
  { asHost: (context: BrowserContext) => Promise<void> },
  { hostState: State }
>({
  hostState: [
    async ({ playwright }, use) => {
      // Saved by a test that logged in while it still could: see keycloak-test.sh.
      if (process.env.HOST_STATE) {
        await use(JSON.parse(readFileSync(process.env.HOST_STATE, 'utf8')));
        return;
      }
      await refuseToTakeQuizzes();
      const browser = await playwright.request.newContext();
      const user = newUser();
      try {
        await register(browser, new URL(process.env.BASE_URL!).origin, user);
        await use(await browser.storageState());
      } finally {
        await deleteUsers(browser, user.username);
        await browser.dispose();
      }
    },
    { scope: 'worker' },
  ],

  /** Logs in a context that a test made itself. Contexts of players are left as guests. */
  asHost: async ({ hostState }, use) => {
    await use((context) => context.addCookies(hostState.cookies));
  },

  // The page that the test is given is the host's.
  page: async ({ page, asHost }, use) => {
    await asHost(page.context());
    await use(page);
  },

  // So are its requests, with the proof that a change needs.
  request: async ({ playwright, hostState, baseURL }, use) => {
    const token = hostState.cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value;
    const request = await playwright.request.newContext({
      baseURL,
      storageState: hostState,
      extraHTTPHeaders: { 'X-XSRF-TOKEN': token },
      ignoreHTTPSErrors: true,
    });
    await use(request);
    // A host may have only so many games that are not over, and a worker has one host for all its
    // tests: those that the test left are ended.
    const running = await request.get('/api/games');
    // Not for a test that has ended the login.
    if (running.ok()) {
      const { games } = (await running.json()) as {
        games: { pin: string; role: string; token: string }[];
      };
      for (const { pin, token } of games.filter(({ role }) => role === 'host')) {
        const headers = { 'Game-Token': token };
        expect((await request.post(`/api/games/${pin}/finish`, { headers })).status()).toBe(204);
      }
    }
    await request.dispose();
  },
});
