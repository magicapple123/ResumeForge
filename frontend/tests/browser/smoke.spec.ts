// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { expectNoOverflow, isSmallViewport, openApp, openPage, shot, waitForReady } from "./helpers";

/** Retained shell routes: route -> document-title prefix (`<页面> · 简历通`). */
const ROUTES: [string, RegExp][] = [
  ["/profile", /我的资料 · /],
  ["/jobs", /岗位广场 · /],
  ["/resumes", /简历中心 · /],
  ["/tracker", /求职进度 · /],
  ["/interview", /模拟面试 · /],
  ["/ai", /AI 协作 · /],
  ["/materials", /资料箱 · /],
  ["/search", /搜索 · /],
  ["/settings", /设置 · /],
  ["/favorites", /收藏夹 · /],
  ["/trash", /回收站 · /],
  ["/knowledge", /知识库 · /],
  ["/research", /公司调研 · /],
  ["/analytics", /求职统计 · /],
  ["/claims", /事实台账 · /],
  ["/claims/drill", /事实核对 · /],
  ["/resumes/external", /外部简历 · /],
];

/** Desktop-only destinations that render the shared "explain" page in the browser edition. */
const DESKTOP_ONLY: [string, string][] = [
  ["/apply", "投递台"],
  ["/webform", "网申填表"],
  ["/mail", "邮件"],
  ["/assistant", "求职助手"],
  ["/skills", "工作台"],
];

test.describe("browser preview smoke", () => {
  test("boots under /ResumeForge/, accepts onboarding and serves the PWA manifest + build metadata", async ({
    page,
  }, testInfo) => {
    const apiRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
    });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await openApp(page);
    await expect(page.locator("main#main-content")).toBeVisible();
    // The brand mark and save-status live in the desktop header; the mobile header omits them.
    if (!isSmallViewport(testInfo)) {
      await expect(page.getByTestId("brand-home-link")).toBeVisible();
      await expect(page.getByTestId("save-status")).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: /从零到第一份可交付简历/ })).toBeVisible();
    await expect(page.getByTestId("update-banner")).toHaveCount(0);

    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(manifestHref).toBe("/ResumeForge/browser/manifest.webmanifest");
    const manifest = await page.evaluate(async () => {
      const response = await fetch("/ResumeForge/browser/manifest.webmanifest");
      return { status: response.status, body: await response.json() };
    });
    expect(manifest.status).toBe(200);
    expect(manifest.body.scope).toBe("/ResumeForge/");
    expect(manifest.body.start_url).toBe("/ResumeForge/");
    expect(manifest.body.icons.length).toBeGreaterThanOrEqual(2);

    const version = await page.evaluate(async () => {
      const response = await fetch("/ResumeForge/browser/browser-version.json");
      return response.json();
    });
    expect(version.flavor).toBe("browser");
    expect(version.browserVersion).toContain("2.6.6-browser.");
    expect(version.commit).toMatch(/^[0-9a-f]{7,}$/);

    const themeColor = await page.locator('meta[name="theme-color"]').getAttribute("content");
    expect(themeColor).toBe("#1f5fbf");
    await expect(
      page.locator('link[rel="apple-touch-icon"][href="/ResumeForge/browser/icons/apple-touch-icon-180.png"]'),
    ).toHaveCount(1);

    if (testInfo.project.name === "chromium-desktop") {
      const registration = await page.evaluate(async () => {
        const ready = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
        ]);
        if (!ready) return null;
        return { scope: ready.scope, script: ready.active?.scriptURL ?? "", state: ready.active?.state ?? "" };
      });
      expect(registration).not.toBeNull();
      expect(registration!.scope).toBe(
        await page.evaluate(() => new URL("/ResumeForge/", location.origin).href),
      );
      expect(registration!.script).toContain("/ResumeForge/sw.js");
      expect(registration!.state).toBe("activated");
    }

    await shot(page, testInfo, "home");
    expect(apiRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    await expectNoOverflow(page);
  });

  test("renders every retained route and the trimmed-route explanation pages", async ({ page }, testInfo) => {
    await openApp(page);
    for (const [route, title] of ROUTES) {
      await openPage(page, route, title);
      await expect(page.locator("main#main-content")).not.toContainText("Something went wrong");
      if (testInfo.project.name === "chromium-desktop") {
        await shot(page, testInfo, `route-${route.slice(1).replace(/\//g, "-")}`);
      }
    }

    for (const [route, label] of DESKTOP_ONLY) {
      await openPage(page, route, new RegExp(`${label} · `));
      const panel = page.locator("section.panel.only, .onlycontent").first();
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("heading", { name: label })).toBeVisible();
      await expect(panel.locator(".edition")).toContainText("仅桌面版");
      // Explanation: why the desktop edition is required, what the browser can do instead,
      // which records are preserved, and a desktop download link.
      await expect(panel.getByText(/浏览器里可以这样做/)).toBeVisible();
      const download = panel.locator('a[href^="https://"]').first();
      await expect(download).toBeVisible();
    }

    // Dedicated favorites / trash views render under their own routes.
    await openPage(page, "/favorites", /收藏夹 · /);
    await expect(page.locator("main#main-content")).toBeVisible();
    await openPage(page, "/trash", /回收站 · /);
    await expect(page.locator("main#main-content")).toBeVisible();
  });

  test("deep links survive a hard reload and unknown paths fall back to home", async ({ page }, testInfo) => {
    await openApp(page);

    await page.goto("./jobs?q=engineer&favorite=1");
    await waitForReady(page);
    await expect(page).toHaveTitle(/岗位广场 · /);
    await page.reload();
    await waitForReady(page);
    await expect(page).toHaveTitle(/岗位广场 · /);
    await expect(page).toHaveURL(/\/jobs\?q=engineer&favorite=1$/);

    await page.goto("./profile?section=basic_info");
    await waitForReady(page);
    await expect(page).toHaveTitle(/我的资料 · /);
    if (!isSmallViewport(testInfo)) {
      // Desktop renders the profile form fields inline; mobile shows an overview card behind "编辑资料".
      await expect(page.locator('input#profile-name-input')).toBeVisible();
      await page.reload();
      await waitForReady(page);
      await expect(page.locator('input#profile-name-input')).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "编辑资料" })).toBeVisible();
    }

    await page.goto("./does-not-exist");
    await waitForReady(page);
    await expect(page).toHaveTitle(/首页 · /);
    await expect(page.getByRole("heading", { name: /从零到第一份可交付简历/ })).toBeVisible();
    await expectNoOverflow(page);
  });

  test("mobile navigation drawer and layout stay usable", async ({ page }, testInfo) => {
    test.skip(!isSmallViewport(testInfo), "mobile-viewport specific");
    await openApp(page);
    await expectNoOverflow(page);
    await expect(page.getByTestId("menu-button")).toBeVisible();

    await page.getByTestId("menu-button").click();
    const drawer = page.getByTestId("mobile-nav-drawer");
    await expect(drawer).toBeVisible();
    await drawer.getByRole("menuitem", { name: /岗位广场/ }).first().click();
    await expect(page).toHaveTitle(/岗位广场 · /);
    await expect(drawer).toBeHidden();
    await expectNoOverflow(page);
    await shot(page, testInfo, "jobs-mobile");

    await page.goto("./profile");
    await waitForReady(page);
    await expect(page).toHaveTitle(/我的资料 · /);
    await expectNoOverflow(page);
    await page.goto("./settings");
    await waitForReady(page);
    await expect(page).toHaveTitle(/设置 · /);
    await expectNoOverflow(page);
  });
});
