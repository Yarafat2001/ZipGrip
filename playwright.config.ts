import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = process.env.ZIPGRIP_WEB_PORT ?? "3000";
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

/**
 * End-to-end tests run against the unified production server (`server.ts --prod`),
 * which serves the built SPA from `dist/` and hosts the API on the same origin.
 *
 * `npm run test:e2e` builds the SPA first (`npm run build && playwright test`).
 * A locally running server on port 3000 is reused when present.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: WEB_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npm run preview",
    url: `${WEB_URL}/health/live`,
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
    stdout: "pipe",
    stderr: "pipe",
    env: {
      HOST: "127.0.0.1",
      PORT: WEB_PORT,
      // Deterministic local-only secrets for the test run (well over 32 chars).
      JWT_SIGNING_KEY: "zipgrip-e2e-jwt-signing-key-0123456789abcdef",
      // Enables the documented demo account (amina@zipgrip.com / StrongPass123!) in prod mode.
      DEMO_USER_PASSWORD: "StrongPass123!",
      // Local bootstrap is allowed in tests via the explicit flag; never set this in real production.
      ALLOW_ADMIN_BOOTSTRAP: "true",
      // Isolated embedded PostgreSQL instance per E2E run (keeps ./data/pgdata untouched).
      PGDATA_DIR: "memory",
    },
  },
});
