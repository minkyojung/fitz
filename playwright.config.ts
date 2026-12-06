import { defineConfig, devices } from "@playwright/test"

// The page in a real browser, given by the real server from the built app/dist (e2e/server.ts starts it). The browser
// has no window. The real app has one, so its tests are run apart, with playwright.app.config.ts.
export default defineConfig({
  testDir: "e2e",
  testIgnore: "**/app.spec.ts",
  // each worker starts its own server on its own copy of the book (e2e/server.ts), so workers do not meet
  workers: 4,
  retries: 0,
  forbidOnly: true,
  reporter: "list",
  timeout: 30_000,
  // a test that fails leaves its trace (test-results/…/trace.zip: npx playwright show-trace): a failure seldom seen can be
  // looked at as it was, not guessed at or tried again
  use: { trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
})
