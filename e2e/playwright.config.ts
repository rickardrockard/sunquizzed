import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  forbidOnly: true,
  // No retries: a flow that only passes the second time is a defect to look at.
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL,
    // The tests look for the English texts.
    locale: 'en-US',
  },
});
