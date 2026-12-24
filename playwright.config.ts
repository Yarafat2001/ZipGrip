import { defineConfig, devices } from "@playwright/test";

const API_PORT = process.env.ZIPGRIP_API_PORT ?? "5000";
const API_URL = `http://localhost:${API_PORT}`;
const WEB_URL = "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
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
  // Starts the real ASP.NET Core API and the built SPA preview server (which proxies /api).
  // Locally, already-running servers on these ports are reused.
  webServer: [
    {
      command:
        "dotnet run --project backend/ZipGrip.Api/ZipGrip.Api.csproj --launch-profile http",
      url: `${API_URL}/health/live`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: "npm run preview",
      url: WEB_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: {
        VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`,
      },
    },
  ],
});
