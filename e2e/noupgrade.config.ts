import { defineConfig } from '@playwright/test';

// The tests of the stack with a proxy that holds back the upgrade. Run them with proxy-test.sh.
export default defineConfig({
  testDir: './noupgrade',
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL,
    // The tests look for the English texts.
    locale: 'en-US',
  },
});
