import { defineConfig, devices } from "@playwright/test"

// The page in a real browser, given by the real server from the built app/dist (e2e/server.ts starts it). The browser
// has no window. The real app has one, so its tests are run apart, with playwright.app.config.ts.
export default defineConfig({
  testDir: "e2e",
  testIgnore: "**/app.spec.ts",
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: "list",
  timeout: 30_000,
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
})
