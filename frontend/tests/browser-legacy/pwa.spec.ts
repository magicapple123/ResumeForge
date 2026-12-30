// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { chromium, expect, test, type Page } from "@playwright/test";
import os from "node:os";
import path from "node:path";
import { openApp, openPage, shot, waitForReady } from "./helpers";

const APP_URL =
  process.env.BROWSER_E2E_BASE_URL ?? "http://127.0.0.1:4187/ResumeForge/";

async function editProfile(
  page: Page,
  values: { name?: string; phone?: string; city?: string },
): Promise<void> {
  await openPage(page, "/profile", /我的资料 · /);
  await page.getByRole("button", { name: "编辑资料" }).click();
  if (values.name) await page.locator("#profile-name-input").fill(values.name);
  if (values.phone) await page.locator('input[aria-label="手机"]').fill(values.phone);
  if (values.city) await page.locator('input[aria-label="城市"]').fill(values.city);
  await page.getByRole("button", { name: "保存修改" }).click();
  // Saving exits editing mode and the "编辑资料" entry returns.
  await expect(page.getByRole("button", { name: "编辑资料" })).toBeVisible();
}

test.describe("PWA, offline and persistence", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "service worker/persistence coverage runs on Chromium desktop");
  });

  test("service worker precaches only the static shell, works offline and keeps editing local data", async ({
    page,
    context,
  }, testInfo) => {
    await openApp(page);
    await editProfile(page, { name: "离线用户", phone: "13900000002" });

    const swInfo = await page.evaluate(async () => {
      const ready = await navigator.serviceWorker.ready;
      return { scope: ready.scope, active: ready.active?.scriptURL ?? "" };
    });
    expect(swInfo.scope).toBe(new URL("/ResumeForge/", APP_URL).href);
    expect(swInfo.active).toContain("/ResumeForge/sw.js");
    // First load is uncontrolled; reload so the page sits inside the service worker scope.
    await page.reload();
    await waitForReady(page);
    await expect
      .poll(async () => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), {
        timeout: 15_000,
      })
      .toBe(true);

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
    await waitForReady(page);
    await expect(page).toHaveTitle(/我的资料 · /);
    await expect(page.getByTestId("offline-banner")).toBeVisible();
    await expect(page.locator("#profile-name-input")).toHaveValue("离线用户");

    await page.goto("./jobs");
    await waitForReady(page);
    await expect(page).toHaveTitle(/岗位广场 · /);

    await editProfile(page, { city: "离线城市" });
    await page.reload();
    await waitForReady(page);
    await expect(page.locator('input[aria-label="城市"]')).toHaveValue("离线城市");
    await shot(page, testInfo, "offline-profile");

    // Back online: the offline banner disappears; the synthetic install prompt drives the install flow.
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
    await page.locator(".toptools button[aria-label='更多选项']").click();
    await page.getByRole("menuitem", { name: "安装浏览器版" }).click();
    const installDrawer = page.locator(".ant-drawer-open, .ant-modal-open").first();
    await expect(installDrawer).toBeVisible();
    const installButton = installDrawer.getByRole("button", { name: "安装浏览器应用" });
    await expect(installButton).toBeVisible();
    await installButton.click();
    await expect
      .poll(async () =>
        page.evaluate(
          () => Boolean((window as unknown as { __installPrompted?: boolean }).__installPrompted),
        ),
      )
      .toBe(true);
    await page.keyboard.press("Escape");

    // The header version button opens the v3 version summary drawer with real app version + commit.
    await page.locator(".toptools button.preview").first().click();
    const summary = page.getByRole("dialog", { name: "版本与差异" });
    await expect(summary).toBeVisible();
    const summaryText = (await summary.innerText()).replace(/\s+/g, " ");
    expect(summaryText).toContain("v2.6.6");
    const commitMatch = summaryText.match(/当前构建 ([0-9a-f]{7,})/);
    expect(commitMatch?.[1]).toMatch(/^[0-9a-f]{7,}$/);
    expect(summaryText).toContain("平台差异");
    for (const link of ["投递台", "网申填表", "邮件", "求职助手", "工作台"]) {
      expect(summaryText).toContain(link);
    }
    await shot(page, testInfo, "version-summary-drawer");
    await page.keyboard.press("Escape");
    await expect(summary).toBeHidden();
  });

  test("data survives a full browser close and reopen with the same profile", async ({}, testInfo) => {
    // Persistent profiles are kept under the OS temp dir: placing the Chromium profile under the
    // evidence/screenshot folder can block the site-storage (OPFS/IDB) mount on this host.
    const profileDir = path.join(os.tmpdir(), `rf-browser-e2e-profile-${Date.now()}`);
    let context = await chromium.launchPersistentContext(profileDir, {
      locale: "zh-CN",
      viewport: { width: 1440, height: 900 },
    });
    let page = context.pages()[0] ?? (await context.newPage());
    await page.goto(APP_URL);
    await page.locator("main#main-content").waitFor({ state: "visible" });
    const firstModal = page.locator(".ant-modal").filter({ hasText: "开始使用简历通" });
    await firstModal.waitFor({ state: "visible", timeout: 15_000 });
    await firstModal.getByRole("checkbox").check();
    await firstModal.getByRole("button", { name: /进入工作区/ }).click();
    await expect(firstModal).toBeHidden();

    await editProfile(page, { name: "重启保持用户" });
    await context.close();
    // Release the OPFS/IDB lock before the relaunch reopens the same profile.
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    context = await chromium.launchPersistentContext(profileDir, {
      locale: "zh-CN",
      viewport: { width: 1440, height: 900 },
    });
    page = context.pages()[0] ?? (await context.newPage());
    await page.goto(`${APP_URL}profile`);
    await waitForReady(page);
    await expect(page.locator("#profile-name-input")).toHaveValue("重启保持用户");
    // Onboarding acknowledgement is stored in IndexedDB preferences and survives the restart too.
    await expect(page.locator(".ant-modal").filter({ hasText: "开始使用简历通" })).toHaveCount(0);
    await shot(page, testInfo, "after-browser-restart");
    await context.close();
  });
});
