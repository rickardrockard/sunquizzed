import { defineConfig } from '@playwright/test';

// Makes the backend run out of memory. Only scripts/ci/images.sh runs it, on a backend with a small
// heap: see compose.memory.yaml.
export default defineConfig({
  testDir: './memory',
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  use: { baseURL: process.env.BASE_URL, locale: 'en-US' },
});
