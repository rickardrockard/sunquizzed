import { defineConfig } from '@playwright/test';

// The tests of the stack behind an HTTPS proxy. Run them with proxy-test.sh, which starts it.
export default defineConfig({
  testDir: './proxy',
  forbidOnly: true,
  retries: 0,
  // One at a time: a test that uses up the wrong PINs of an address would disturb the others.
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL,
    // The proxy's certificate is self-signed.
    ignoreHTTPSErrors: true,
    // The tests look for the English texts.
    locale: 'en-US',
  },
});
