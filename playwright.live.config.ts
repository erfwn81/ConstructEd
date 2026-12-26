import { execFileSync } from "node:child_process";
import { defineConfig } from "@playwright/test";

const PORT = 3211;

// Workers read this file too. They get the answer from the environment.
process.env.LOCAL_SUPABASE ??= execFileSync("npx", ["supabase", "status", "-o", "json"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "ignore"],
});
const { API_URL, PUBLISHABLE_KEY } = JSON.parse(process.env.LOCAL_SUPABASE) as Record<string, string>;

/**
 * Several students in one real class, each in their own browser, against the
 * Supabase that "npm run supabase" starts on this computer.
 */
export default defineConfig({
  testDir: "tests/live",
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  timeout: 90_000,
  expect: { timeout: 15_000 },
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
    env: { NEXT_PUBLIC_SUPABASE_URL: API_URL!, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY! },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
