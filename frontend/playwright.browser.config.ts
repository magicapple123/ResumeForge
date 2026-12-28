import { defineConfig, devices } from "@playwright/test";

/**
 * Real-browser verification for the browser preview flavour.
 *
 * Build first (`pnpm run build:browser`) and then run `pnpm run test:browser` (or
 * `pnpm exec playwright test --config playwright.browser.config.ts`). The preview server serves the
 * emitted dist-browser under the fixed /ResumeForge/ base path, exactly like GitHub Pages.
 */
const PORT = Number(process.env.BROWSER_E2E_PORT ?? 4174);
const BASE_URL = process.env.BROWSER_E2E_BASE_URL ?? `http://127.0.0.1:${PORT}/ResumeForge/`;

export default defineConfig({
  testDir: "./tests/browser",
  outputDir: "../runtime/browser-e2e-output",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { outputFolder: "../runtime/browser-e2e-report", open: "never" }]],
  use: {
    baseURL: BASE_URL,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    headless: true,
    trace: "retain-on-failure",
    screenshot: "off",
    video: "off",
    serviceWorkers: "allow",
    acceptDownloads: true,
  },
  webServer: process.env.BROWSER_E2E_NO_SERVER
    ? undefined
    : {
        command: `pnpm exec vite preview --mode browser --host 127.0.0.1 --port ${PORT} --strictPort`,
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
  projects: [
    {
      name: "chromium-desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "firefox-desktop",
      use: { ...devices["Desktop Firefox"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "webkit-desktop",
      use: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "android-chrome",
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "iphone-safari",
      use: { ...devices["iPhone 13"] },
    },
  ],
});
