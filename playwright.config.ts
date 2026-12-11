import { defineConfig, devices } from '@playwright/test';
import { localStack } from './e2e/stack';

// Browser tests: the production build of the site, served locally, talking to a local
// Supabase stack (`npm run db:start`). Nothing here touches the hosted project.
const stack = localStack();
process.env.E2E_STACK = JSON.stringify(stack);

const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'smoke.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://127.0.0.1:${PORT}/spoiler-warning/`,
    timezoneId: 'UTC',
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
  webServer: {
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/spoiler-warning/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      VITE_SUPABASE_URL: stack.url,
      VITE_SUPABASE_ANON_KEY: stack.anonKey,
      VITE_GOOGLE_CLIENT_ID: '',
    },
  },
});
