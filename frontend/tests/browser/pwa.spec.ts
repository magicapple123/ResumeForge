// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { chromium, expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { openApp, openPage, SHOT_DIR, shot, waitForReady } from "./helpers";

const APP_URL = "http://127.0.0.1:4174/ResumeForge/";

test.describe("PWA, offline and persistence", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "service worker/persistence coverage runs on Chromium desktop");
  });

  test("service worker precaches only static shell, works offline and keeps editing local data", async ({ page, context }, testInfo) => {
    await openApp(page);
    await openPage(page, "/profile", "profile-page");
    await page.getByTestId("profile-field-basic_info.name").fill("离线用户");
    await page.getByTestId("profile-field-basic_info.phone").fill("13900000002");
    await page.getByTestId("profile-save-basic_info").click();
    await expect(page.getByTestId("profile-dirty-basic_info")).toHaveCount(0);

    const swInfo = await page.evaluate(async () => {
      const ready = await navigator.serviceWorker.ready;
      return { scope: ready.scope, active: ready.active?.scriptURL ?? "" };
    });
    expect(swInfo.scope).toBe(new URL("/ResumeForge/", APP_URL).href);
    expect(swInfo.active).toContain("/ResumeForge/sw.js");
    // First load is uncontrolled; reload so the page is inside the service worker scope.
    await page.reload();
    await waitForReady(page);
    await expect.poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 }).toBe(true);

    const cacheReport = await page.evaluate(async () => {
      const names = await caches.keys();
      const result: Record<string, string[]> = {};
      for (const name of names) {
        const cache = await caches.open(name);
        result[name] = (await cache.keys()).map((request) => new URL(request.url).pathname).sort();
      }
      return result;
    });
    const allCached = Object.values(cacheReport).flat();
    expect(allCached.some((item) => item === "/ResumeForge/index.html")).toBe(true);
    expect(allCached.some((item) => item === "/ResumeForge/browser/empty-v7.db")).toBe(true);
    expect(allCached.some((item) => item.includes("/assets/"))).toBe(true);
    expect(allCached.some((item) => item.endsWith("/sw.js"))).toBe(false);
    expect(allCached.some((item) => item.includes("/api/"))).toBe(false);
    expect(allCached.some((item) => item.includes("resume_forge.db"))).toBe(false);
    expect(allCached.some((item) => item.includes("backup"))).toBe(false);

    // Go offline: the shell, deep links, saved data and new edits must keep working.
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.getByTestId("offline-banner")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("profile-page")).toBeVisible();
    await expect(page.getByTestId("offline-banner")).toBeVisible();
    await expect(page.getByTestId("profile-field-basic_info.name")).toHaveValue("离线用户");
    await page.goto("./jobs");
    await expect(page.getByTestId("jobs-page")).toBeVisible();
    await page.goto("./profile");
    await waitForReady(page);
    await page.getByTestId("profile-field-basic_info.city").fill("离线城市");
    await page.getByTestId("profile-save-basic_info").click();
    await expect(page.getByTestId("profile-dirty-basic_info")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("profile-field-basic_info.city")).toHaveValue("离线城市");
    await shot(page, testInfo, "offline-profile");

    // Back online: the offline banner disappears; the synthetic install prompt drives the install button.
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByTestId("offline-banner")).toBeHidden();
    await page.evaluate(() => {
      const event = new Event("beforeinstallprompt") as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string }>;
      };
      event.prompt = async () => {
        (window as unknown as { __installPrompted?: boolean }).__installPrompted = true;
      };
      event.userChoice = Promise.resolve({ outcome: "accepted" });
      window.dispatchEvent(event);
    });
    await expect(page.getByTestId("install-button")).toBeVisible();
    await page.getByTestId("install-button").click();
    await expect.poll(async () => page.evaluate(() => Boolean((window as unknown as { __installPrompted?: boolean }).__installPrompted))).toBe(true);

    // Version drawer reads the generated metadata and explains the preview/desktop relationship.
    await page.getByTestId("version-badge").click();
    await expect(page.getByTestId("version-browser")).toContainText("2.6.6-browser.");
    await expect(page.getByTestId("version-commit")).not.toBeEmpty();
    await expect(page.getByTestId("version-release")).toBeVisible();
    await expect(page.getByTestId("version-drawer")).toBeVisible();
    await shot(page, testInfo, "version-drawer");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("version-browser")).toBeHidden();
  });

  test("data survives a full browser close and reopen with the same profile", async ({}, testInfo) => {
    mkdirSync(SHOT_DIR, { recursive: true });
    const profileDir = path.join(SHOT_DIR, "..", `browser-e2e-profile-${Date.now()}`);
    let context = await chromium.launchPersistentContext(profileDir, { locale: "zh-CN", viewport: { width: 1440, height: 900 } });
    let page = context.pages()[0] ?? (await context.newPage());
    await page.goto(APP_URL);
    await page.getByTestId("home-page").waitFor();
    await page.getByTestId("onboarding-accept-checkbox").waitFor({ state: "visible" });
    await page.getByTestId("onboarding-accept-checkbox").click();
    await page.getByTestId("onboarding-accept-button").click();
    await page.goto(`${APP_URL}profile`);
    await page.getByTestId("profile-page").waitFor();
    await page.getByTestId("profile-field-basic_info.name").fill("重启保持用户");
    await page.getByTestId("profile-save-basic_info").click();
    await expect(page.getByTestId("profile-dirty-basic_info")).toHaveCount(0);
    await context.close();

    context = await chromium.launchPersistentContext(profileDir, { locale: "zh-CN", viewport: { width: 1440, height: 900 } });
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`${APP_URL}profile`);
    await page.getByTestId("profile-page").waitFor();
    await expect(page.getByTestId("profile-field-basic_info.name")).toHaveValue("重启保持用户");
    // Onboarding acknowledgement is stored in IndexedDB preferences and survives the restart too.
    await expect(page.getByTestId("onboarding-accept-checkbox")).toHaveCount(0);
    await shot(page, testInfo, "after-browser-restart");
    await context.close();
  });
});
