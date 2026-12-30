import { defineConfig } from '@playwright/test';

// Steps between which keycloak-test.sh resets a password, changes secrets and stops Keycloak, and
// those around the backup of hosting-test.sh.
export default defineConfig({
  testDir: './restarts',
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL,
    // hosting-test.sh serves HTTPS with a certificate of its own.
    ignoreHTTPSErrors: true,
    locale: 'en-US',
  },
});
