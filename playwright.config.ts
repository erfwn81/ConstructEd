import { defineConfig } from "@playwright/test";

const PORT = 3210;

/** Plays the demo in a real browser, against a production build, at both widths. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  // The tests mostly wait for simulated classmates, so they can overlap.
  workers: 6,
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  // The simulated classmates take a few seconds to answer.
  expect: { timeout: 20_000 },
  reporter: "list",
  use: {
    browserName: "chromium",
    baseURL: `http://localhost:${PORT}`,
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "laptop", use: { viewport: { width: 1366, height: 768 } } },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
