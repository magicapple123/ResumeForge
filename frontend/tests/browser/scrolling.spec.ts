// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { expectNoOverflow, openApp, openPage } from "./helpers";

const SCROLL = '[data-testid="scroll-container"]';

interface ScrollSnapshot {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  overflowY: string;
  top: number;
  bottom: number;
}

async function readScroll(page: Page): Promise<ScrollSnapshot> {
  return page.locator(SCROLL).evaluate((node) => {
    const el = node as HTMLElement;
    const rect = el.getBoundingClientRect();
    return {
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      overflowY: getComputedStyle(el).overflowY,
      top: rect.top,
      bottom: rect.bottom,
    };
  });
}

async function wheelContent(page: Page, deltaY: number): Promise<void> {
  const box = await page.locator(SCROLL).boundingBox();
  if (!box) throw new Error("scroll container has no bounding box");
  await page.mouse.move(box.x + Math.min(box.width - 80, 520), box.y + Math.min(box.height - 80, 360));
  await page.mouse.wheel(0, deltaY);
}

async function touchSwipeUp(page: Page, x: number, fromY: number, toY: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y: fromY }],
  });
  const steps = 12;
  for (let index = 1; index <= steps; index += 1) {
    const y = fromY + ((toY - fromY) * index) / steps;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y }],
    });
    await page.waitForTimeout(25);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(500);
}

test.describe("real viewport scrolling — desktop Chromium", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop scroll journey runs on Chromium desktop");
  });

  test("1366x768: wheel scrolls the single main pane, sticky header/sidebar stay put, brand returns to top", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openApp(page, "/");
    await expectNoOverflow(page);

    const initial = await readScroll(page);
    expect(initial.overflowY).toBe("auto");
    expect(initial.scrollHeight).toBeGreaterThan(initial.clientHeight);
    expect(initial.bottom).toBeLessThanOrEqual(768 + 1);
    expect(initial.top).toBeGreaterThanOrEqual(60);
    expect(await page.locator("#root").evaluate((el) => getComputedStyle(el).overflowY)).toBe("hidden");

    const headerBox = await page.locator(".app-header, .bp-header").first().boundingBox();
    const sideBox = await page.locator(".app-sider, .bp-sider").first().boundingBox();
    expect(headerBox?.y).toBeLessThanOrEqual(1);
    expect(sideBox?.height).toBeGreaterThan(700);

    await wheelContent(page, 520);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(120);
    const scrolled = await readScroll(page);
    expect(scrolled.scrollHeight).toBe(initial.scrollHeight);

    const headerAfter = await page.locator(".app-header, .bp-header").first().boundingBox();
    const sideAfter = await page.locator(".app-sider, .bp-sider").first().boundingBox();
    expect(Math.abs((headerAfter?.y ?? 99) - (headerBox?.y ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((sideAfter?.y ?? 99) - (sideBox?.y ?? 0))).toBeLessThanOrEqual(1);

    await page.locator("#brand-home-link, [data-testid=brand-home-link]").first().click();
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);
  });

  test("1366x768: settings and the long profile form end CTA are visible and clickable", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openApp(page, "/settings");
    await expect(page.getByTestId("settings-page")).toBeVisible();

    const settingsScroll = await readScroll(page);
    expect(settingsScroll.scrollHeight).toBeGreaterThan(settingsScroll.clientHeight);
    await page.locator(SCROLL).evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(500);
    const versionButton = page.getByTestId("settings-open-version");
    await expect(versionButton).toBeInViewport();
    await versionButton.click();
    await expect(page.getByTestId("version-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("version-drawer")).toBeHidden();

    await openPage(page, "/profile", "profile-page");
    const profileScroll = await readScroll(page);
    expect(profileScroll.scrollHeight).toBeGreaterThan(profileScroll.clientHeight);
    await page.locator(SCROLL).evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    const lastSection = page.getByTestId("profile-section-languages");
    await expect(lastSection).toBeVisible();
    const addLanguage = page.getByTestId("profile-add-languages");
    await addLanguage.scrollIntoViewIfNeeded();
    await addLanguage.click();
    const languageInput = page.locator('[data-testid^="profile-field-languages."]').first();
    await languageInput.fill("日语");
    const saveButton = page.locator('[data-testid^="profile-save-"]').last();
    await saveButton.scrollIntoViewIfNeeded();
    await expect(saveButton).toBeEnabled();
    await expect(saveButton).toBeInViewport();
    await saveButton.click();
    await expect(page.getByTestId("profile-saved")).toBeVisible();
    expect((await readScroll(page)).scrollTop).toBeGreaterThan(300);
    await expectNoOverflow(page);
  });

  test("1366x768: navigation and browser Back/Forward reset the scroll pane; sidebar nav can scroll", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openApp(page, "/");
    await wheelContent(page, 900);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(200);

    await page.locator(".app-sider, .bp-sider").first().getByRole("menuitem", { name: /设置/ }).first().click();
    await expect(page.getByTestId("settings-page")).toBeVisible();
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);
    await expect
      .poll(async () => {
        const snapshot = await readScroll(page);
        return snapshot.scrollHeight > snapshot.clientHeight;
      })
      .toBe(true);
    await wheelContent(page, 600);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(80);

    await page.goBack();
    await page.getByTestId("home-page").waitFor({ state: "visible" });
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);
    await page.goForward();
    await page.getByTestId("settings-page").waitFor({ state: "visible" });
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);

    const nav = page.locator(".app-nav-menu").first();
    const navMetrics = await nav.evaluate((node) => {
      const el = node as HTMLElement;
      return {
        overflowY: getComputedStyle(el).overflowY,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      };
    });
    expect(navMetrics.overflowY).toBe("auto");
    expect(navMetrics.scrollHeight).toBeGreaterThan(navMetrics.clientHeight);
    await nav.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect(
      page.locator(".app-sider").getByRole("menuitem", { name: "搜索" }),
    ).toBeInViewport();
    await expect(page.getByTestId("browser-guide-button")).toBeVisible();
    await expectNoOverflow(page);
  });

  test("1024x600: compact sidebar, dataset and version controls stay reachable and long content scrolls", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await openApp(page, "/settings");
    await expect(page.getByTestId("settings-page")).toBeVisible();
    await expect(page.getByTestId("dataset-select")).toBeVisible();
    await expect(page.getByTestId("version-badge")).toBeVisible();
    const compact = await readScroll(page);
    expect(compact.scrollHeight).toBeGreaterThan(compact.clientHeight);
    await wheelContent(page, 500);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(100);
    await expectNoOverflow(page);
  });
});

test.describe("real viewport scrolling — Chromium Android touch viewport", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "android-chrome", "touch scroll journey runs on Chromium Android viewport");
  });

  test("390x844: touch swipe scrolls, scroll-to-top works, and the navigation drawer stays usable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/");
    await expectNoOverflow(page);
    const before = await readScroll(page);
    expect(before.scrollHeight).toBeGreaterThan(before.clientHeight);
    expect(before.bottom).toBeLessThanOrEqual(844 + 1);

    await touchSwipeUp(page, 195, 690, 260);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(120);
    const scrolled = await readScroll(page);
    expect(scrolled.scrollTop).toBeGreaterThan(120);

    const topButton = page.getByTestId("scroll-top-button");
    await expect(topButton).toBeVisible();
    await topButton.click();
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);

    await page.getByTestId("menu-button").click();
    const drawer = page.getByTestId("mobile-nav-drawer");
    await expect(drawer).toBeVisible();
    const drawerBody = drawer.locator(".ant-drawer-body");
    await drawerBody.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await drawer.getByRole("menuitem").filter({ hasText: "设置" }).first().click();
    await expect(page.getByTestId("settings-page")).toBeVisible();
    await expect(drawer).toBeHidden();

    const settingsTop = await readScroll(page);
    expect(settingsTop.scrollHeight).toBeGreaterThan(settingsTop.clientHeight);
    await touchSwipeUp(page, 195, 690, 260);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(120);
    await page.locator(SCROLL).evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    const versionButton = page.getByTestId("settings-open-version");
    await expect(versionButton).toBeInViewport();
    await versionButton.click();
    await expect(page.getByTestId("version-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("version-drawer")).toBeHidden();
    await expectNoOverflow(page);
  });

  test("844x390 landscape: long settings page scrolls by touch and reaches its final action", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page, "/settings");
    await expect(page.getByTestId("settings-page")).toBeVisible();
    const before = await readScroll(page);
    expect(before.scrollHeight).toBeGreaterThan(before.clientHeight);
    await touchSwipeUp(page, 500, 330, 120);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(80);
    await page.locator(SCROLL).evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect(page.getByTestId("settings-open-version")).toBeInViewport();
    await expectNoOverflow(page);
  });
});
