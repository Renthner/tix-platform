import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Same file as helpers.ts: one per stack (port), so parallel runs keep their own admin session.
const AUTH_FILE = path.resolve(
  __dirname,
  `.auth/admin-${new URL(process.env.E2E_BASE_URL ?? 'http://localhost:18090').port || 'default'}.json`,
);
const ci = !!process.env.CI;

/**
 * End-to-end suite against a running stack (`pnpm test:e2e` starts an isolated one, see
 * scripts/e2e/run.mjs). Order matters: the admin project checks the order the shop project placed.
 */
export default defineConfig({
  testDir: '.',
  outputDir: './test-results',
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci
    ? [['list'], ['html', { outputFolder: './playwright-report', open: 'never' }]]
    : [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:18090',
    trace: 'on-first-retry',
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
  },
  // E2E_DEMO=1 (scripts/e2e/run-demo.mjs): only the public demo smoke test against the demo kit.
  projects: process.env.E2E_DEMO === '1' ? [demoProject()] : defaultProjects(),
});

function demoProject() {
  return {
    name: 'demo',
    testMatch: /demo\.spec\.ts/,
    use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
  };
}

function defaultProjects() {
  return [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'shop',
      testMatch: /(shop|not-found|fonts|cookies|seo|theme|seat-accessibility|page-cache)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
      dependencies: ['setup'],
    },
    {
      name: 'admin',
      testMatch:
        /(admin|admin-shell|admin-cleanup|admin-test-purchase|admission|discounts|ticket-self-service|waitlist|waitlist-banner|branding|csp|media|statistics|live-data|theme|admin-alerts|page-cache|legal)\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_FILE,
      },
      dependencies: ['shop'],
    },
    {
      // Accessibility sweep: uses what the shop / admin specs created (admission event, passed-on
      // ticket, orders). Shop pages run in anonymous contexts, admin pages signed in.
      name: 'a11y',
      testMatch: /a11y\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_FILE,
      },
      dependencies: ['admin'],
    },
    {
      // Changes the global default language: must run after everything else.
      name: 'default-locale',
      testMatch: /default-locale\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        storageState: AUTH_FILE,
      },
      dependencies: ['a11y'],
    },
  ];
}
