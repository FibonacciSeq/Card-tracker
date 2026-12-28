import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: "http://127.0.0.1:19006",
    headless: true,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      // The phone layout; tests for other sizes set their own.
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: {
    command: "npx expo start --web --port 19006 --non-interactive",
    url: "http://127.0.0.1:19006",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
