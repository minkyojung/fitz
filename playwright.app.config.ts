// The real Electron app, whose windows show on the screen: run before a pull request, not while working.
import { defineConfig } from "@playwright/test"

import browser from "./playwright.config.ts"

export default defineConfig({ ...browser, testIgnore: [], testMatch: "**/app.spec.ts" })
