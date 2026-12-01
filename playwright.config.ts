import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e", timeout: 60_000, workers: 1,
  use: { baseURL: "http://localhost:3410", channel: process.env.CI ? undefined : "chrome" },
  webServer: { command: "npm run dev:demo -- -p 3410", url: "http://localhost:3410", reuseExistingServer: false, timeout: 120_000 },
});
