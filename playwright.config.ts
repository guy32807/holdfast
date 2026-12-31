import { defineConfig, devices } from "@playwright/test";

const url = process.env.E2E_URL ?? "http://localhost:3701";
const env = { PORT: "3701", HOSTNAME: "localhost", INSECURE_COOKIE: "yes", APP_SECRET: "only-for-the-browser-tests-0123456789" };

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  fullyParallel: true,
  reporter: "line",
  use: { baseURL: url, trace: "retain-on-failure", channel: process.env.CI ? undefined : "chrome" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"], colorScheme: "dark" } },
  ],
  webServer: process.env.E2E_URL ? undefined : { command: "node .next/standalone/server.js", url: `${url}/api/healthz`, env },
});
