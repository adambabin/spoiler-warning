import { defineConfig, devices } from '@playwright/test';

// A quick look at the real, deployed site after each deploy. Read-only: it never signs in.
export default defineConfig({
  testDir: 'e2e',
  testMatch: 'smoke.spec.ts',
  retries: 2,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: process.env.SMOKE_URL ?? 'https://adambabin.github.io/spoiler-warning/',
  },
});
