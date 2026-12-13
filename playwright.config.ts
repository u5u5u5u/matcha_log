import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:8791";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
  },
  projects: [
    { name: "accounts", testMatch: "accounts.setup.ts" },
    { name: "desktop", dependencies: ["accounts"], use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", dependencies: ["accounts"], use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" } },
  ],
  webServer: {
    command: "sh tests/e2e/start-worker.sh",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 8_000 },
  },
});
