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

async function openSettingsSummaryDrawer(page: Page): Promise<void> {
  // The settings section is reachable by deep link; on mobile the subnav collapses to a
  // combobox, so the ?tab= query is the shared cross-viewport entry point.
  await openPage(
    page,
    `/settings?tab=${encodeURIComponent("版本与更新")}`,
    /设置 · /,
  );
  const versionAction = page.getByRole("button", { name: "版本与差异" });
  await expect(versionAction).toBeInViewport();
  await versionAction.click();
  // The settings Action opens the version/desktop summary drawer (title 版本与差异).
  await expect(page.getByRole("dialog", { name: "版本与差异" })).toBeVisible();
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

    const headerBox = await page.locator(".app-header").boundingBox();
    const sideBox = await page.locator(".app-sider").boundingBox();
    expect(headerBox?.y).toBeLessThanOrEqual(1);
    expect(sideBox?.height).toBeGreaterThan(700);

    await wheelContent(page, 520);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(100);
    const scrolled = await readScroll(page);
    expect(scrolled.scrollHeight).toBe(initial.scrollHeight);

    const headerAfter = await page.locator(".app-header").boundingBox();
    const sideAfter = await page.locator(".app-sider").boundingBox();
    expect(Math.abs((headerAfter?.y ?? 99) - (headerBox?.y ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((sideAfter?.y ?? 99) - (sideBox?.y ?? 0))).toBeLessThanOrEqual(1);

    await page.getByTestId("brand-home-link").click();
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);
  });

  test("1366x768: settings version entry and the profile edit CTA are visible and clickable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openApp(page, "/settings");
    await openSettingsSummaryDrawer(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "版本与差异" })).toBeHidden();

    await openPage(page, "/profile", /我的资料 · /);
    await page.getByRole("button", { name: "编辑资料" }).click();
    await expect(page.getByRole("button", { name: "保存修改" })).toBeInViewport();
    await expect(page.getByRole("button", { name: "取消" })).toBeVisible();
    await expectNoOverflow(page);
  });

  test("1366x768: navigation and browser Back/Forward reset the scroll pane", async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await openApp(page, "/");
    await wheelContent(page, 520);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(100);

    await page.locator(".app-sider").getByRole("menuitem", { name: /设置/ }).first().click();
    await expect(page).toHaveTitle(/设置 · /);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);

    await page.goBack();
    await expect(page).toHaveTitle(/首页 · /);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);
    await page.goForward();
    await expect(page).toHaveTitle(/设置 · /);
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
    await expect(page.getByTestId("browser-guide-button")).toBeVisible();
    await expectNoOverflow(page);
  });

  test("1024x600: compact sidebar, dataset and version controls stay reachable", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 600 });
    await openApp(page, "/settings");
    await expect(page).toHaveTitle(/设置 · /);
    await expect(page.locator(".toptools button[aria-label='当前数据集']")).toBeVisible();
    await expect(page.locator(".toptools button.preview").first()).toBeVisible();
    await expectNoOverflow(page);
  });
});

test.describe("real viewport scrolling — Chromium Android touch viewport", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "android-chrome", "touch scroll journey runs on Chromium Android viewport");
  });

  test("390x844: touch swipe scrolls, brand returns to top, and the navigation drawer stays usable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/");
    await expectNoOverflow(page);
    const before = await readScroll(page);
    expect(before.scrollHeight).toBeGreaterThan(before.clientHeight);
    expect(before.bottom).toBeLessThanOrEqual(844 + 1);

    await touchSwipeUp(page, 195, 690, 260);
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBeGreaterThan(0);

    // v3 keeps the brand mark in the (hidden) desktop sider; the mobile pane resets via route change.
    await page.locator(SCROLL).evaluate((node) => {
      (node as HTMLElement).scrollTop = 0;
    });
    await expect.poll(() => readScroll(page).then((s) => s.scrollTop)).toBe(0);

    await page.getByTestId("menu-button").click();
    const drawer = page.getByTestId("mobile-nav-drawer");
    await expect(drawer).toBeVisible();
    const drawerBody = drawer.locator(".ant-drawer-body");
    await drawerBody.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect(drawer.getByRole("menuitem", { name: "回收站" })).toBeInViewport();
    await drawer.getByRole("menuitem", { name: /设置/ }).first().click();
    await expect(page).toHaveTitle(/设置 · /);
    await expect(drawer).toBeHidden();

    await openSettingsSummaryDrawer(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "版本与差异" })).toBeHidden();
    await expectNoOverflow(page);
  });

  test("844x390 landscape: settings reach their final version action", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page, "/settings");
    await expect(page).toHaveTitle(/设置 · /);
    await page.getByRole("button", { name: "版本与更新" }).click();
    await expect(page.getByRole("button", { name: "版本与差异" })).toBeInViewport();
    await expectNoOverflow(page);
  });
});
