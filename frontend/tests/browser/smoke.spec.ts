// SPDX-License-Identifier: Apache-2.0
import { expect, test } from "@playwright/test";
import { expectNoOverflow, isSmallViewport, openApp, openPage, shot, waitForReady } from "./helpers";

const ROUTES: [string, string][] = [
  ["/profile", "profile-page"],
  ["/jobs", "jobs-page"],
  ["/resumes", "resumes-page"],
  ["/tracker", "tracker-page"],
  ["/interview", "interview-page"],
  ["/ai", "ai-page"],
  ["/materials", "materials-page"],
  ["/search", "search-page"],
  ["/settings", "settings-page"],
];

test.describe("browser preview smoke", () => {
  test("boots under /ResumeForge/, accepts onboarding and serves the PWA manifest", async ({ page }, testInfo) => {
    const apiRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
    });
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await openApp(page);
    await expect(page.getByTestId("home-page")).toBeVisible();
    await expect(page.getByTestId("save-status")).toBeVisible();
    await expect(page.getByTestId("version-badge")).toBeVisible();
    await expect(page.getByTestId("onboarding-accept-button")).toBeHidden();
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
    if (isSmallViewport(testInfo)) {
      // The compact mobile header shows only the preview tag; open the version drawer to read the build.
      await page.getByTestId("version-badge").click();
      await expect(page.getByTestId("version-browser")).toContainText(version.browserVersion);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("version-browser")).toBeHidden();
    } else {
      await expect(page.getByText(version.browserVersion).first()).toBeVisible();
    }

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
      expect(registration!.scope).toBe(await page.evaluate(() => new URL("/ResumeForge/", location.origin).href));
      expect(registration!.script).toContain("/ResumeForge/sw.js");
      expect(registration!.state).toBe("activated");
    }

    await shot(page, testInfo, "home");
    expect(apiRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    await expectNoOverflow(page);
  });

  test("renders every retained route and the trimmed-route explanation page", async ({ page }, testInfo) => {
    await openApp(page);
    for (const [route, testId] of ROUTES) {
      await openPage(page, route, testId);
      await expect(page.locator("main#main-content")).not.toContainText("Something went wrong");
      if (testInfo.project.name === "chromium-desktop") await shot(page, testInfo, `route-${route.slice(1)}`);
    }
    await openPage(page, "/apply", "unavailable-page");
    await expect(page.getByTestId("unavailable-home")).toBeVisible();
    await page.goto("./claims/drill");
    await waitForReady(page);
    await expect(page.getByTestId("unavailable-page")).toBeVisible();
    await page.goto("./resumes/external");
    await waitForReady(page);
    await expect(page.getByTestId("unavailable-page")).toBeVisible();

    await page.goto("./favorites");
    await waitForReady(page);
    await expect(page).toHaveURL(/\/jobs\?favorite=1$/);
    await expect(page.getByTestId("jobs-page")).toBeVisible();
    await page.goto("./trash");
    await waitForReady(page);
    await expect(page).toHaveURL(/\/jobs\?view=trash$/);
    await expect(page.getByTestId("jobs-page")).toBeVisible();
  });

  test("deep links survive a hard reload and unknown paths fall back to home", async ({ page }) => {
    await openApp(page);
    await page.goto("./jobs?q=engineer&favorite=1");
    await waitForReady(page);
    await expect(page.getByTestId("jobs-page")).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("jobs-page")).toBeVisible();
    await expect(page).toHaveURL(/\/jobs\?q=engineer&favorite=1$/);

    await page.goto("./profile#profile-section-basic_info");
    await waitForReady(page);
    await expect(page.getByTestId("profile-section-basic_info")).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("profile-section-basic_info")).toBeVisible();

    await page.goto("./resumes?view=trash");
    await waitForReady(page);
    await expect(page.getByTestId("resumes-page")).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("resumes-page")).toBeVisible();
    await expect(page).toHaveURL(/\/resumes\?view=trash$/);

    await page.goto("./does-not-exist");
    await waitForReady(page);
    await expect(page.getByTestId("home-page")).toBeVisible();
    await expectNoOverflow(page);
  });

  test("mobile navigation drawer and layout stay usable", async ({ page }, testInfo) => {
    test.skip(!isSmallViewport(testInfo), "mobile-viewport specific");
    await openApp(page);
    await expectNoOverflow(page);
    await expect(page.getByTestId("menu-button")).toBeVisible();
    await page.getByTestId("menu-button").click();
    await expect(page.getByTestId("mobile-nav-drawer")).toBeVisible();
    await page.getByTestId("mobile-nav-drawer").getByRole("menuitem", { name: /岗位广场/ }).first().click();
    await expect(page.getByTestId("jobs-page")).toBeVisible();
    await expect(page.getByTestId("mobile-nav-drawer")).toBeHidden();
    await expectNoOverflow(page);
    await shot(page, testInfo, "jobs-mobile");
    await page.goto("./profile");
    await waitForReady(page);
    await expect(page.getByTestId("profile-page")).toBeVisible();
    await expectNoOverflow(page);
    await page.goto("./settings");
    await waitForReady(page);
    await expect(page.getByTestId("settings-page")).toBeVisible();
    await expectNoOverflow(page);
  });
});
