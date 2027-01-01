import { defineConfig } from '@playwright/test';

// The tests of the app's one image with a stock Keycloak and PostgreSQL, over HTTPS. Run them with
// hosting-test.sh, which starts them.
export default defineConfig({
  testMatch: ['proxy/{invites,login,media}.spec.ts', 'tests/{flags,full-game}.spec.ts', 'hosting/*.spec.ts', 'restarts/saved-game.spec.ts'],
  forbidOnly: true,
  retries: 0,
  // One at a time: the invites test chooses who may register.
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL,
    // The proxy's certificate is self-signed.
    ignoreHTTPSErrors: true,
    locale: 'en-US',
  },
});
