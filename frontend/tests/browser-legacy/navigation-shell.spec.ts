// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test } from "@playwright/test";
import { openApp, openPage } from "./helpers";

/** Desktop sider menu aria-labels in v3 order; desktop-only entries carry the suffix. */
const DESKTOP_NAV = [
  "首页",
  "岗位广场",
  "简历中心",
  "投递台 · 仅桌面版",
  "网申填表 · 仅桌面版",
  "邮件 · 仅桌面版",
  "求职进度",
  "模拟面试",
  "求职助手 · 仅桌面版",
  "设置",
  "AI 协作",
];

/** Desktop-only destinations: sider/space entry label -> explain-page route. */
const DESKTOP_ONLY_PATHS = [
  ["/apply", "投递台"],
  ["/webform", "网申填表"],
  ["/mail", "邮件"],
  ["/assistant", "求职助手"],
  ["/skills", "工作台"],
] as const;

test.describe("shared shell and desktop-only navigation — desktop Chromium", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop shell assertions run on Chromium desktop");
  });

  test("sidebar reuses the desktop navigation model and labels unsupported entries", async ({ page }) => {
    await openApp(page, "/");
    await expect(page.locator(".app-brand-mark svg, .app-brand-mark .anticon")).toBeVisible();
    await expect(page.locator(".app-brand-name")).toContainText("简历通");
    await expect(page.locator(".app-brand-version")).toContainText("v2.6.6");
    await expect(page.locator(".app-brand-caption")).toContainText("AI 简历工作台");
    expect((await page.locator(".app-header").boundingBox())?.height).toBe(64);
    expect((await page.locator(".app-sider").boundingBox())?.width).toBe(216);

    const menu = page.locator(".app-sider .app-nav-menu");
    const labels = await menu.locator(".ant-menu-item").evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("aria-label") ?? ""),
    );
    expect(labels).toEqual(DESKTOP_NAV);
    await expect(menu.locator(".app-nav-desktop-only, .edition")).toHaveCount(4);

    // Every desktop-only entry opens an explanation with concrete content and a download link.
    for (const [path, label] of DESKTOP_ONLY_PATHS) {
      await openPage(page, path, new RegExp(`${label} · `));
      const panel = page.locator("section.panel.only, .onlycontent").first();
      await expect(panel).toBeVisible();
      await expect(panel.getByRole("heading", { name: label })).toBeVisible();
      await expect(panel.locator(".edition")).toContainText("仅桌面版");
      await expect(panel.getByText(/浏览器里可以这样做/)).toBeVisible();
      const download = panel.locator('a[href^="https://"]').first();
      await expect(download).toBeVisible();
      expect(await download.getAttribute("href")).toMatch(/^https:\/\//);
      // 工作台 lives in the space drawer, not the desktop sider, so it has no sider selection.
      if (DESKTOP_NAV.includes(`${label} · 仅桌面版`)) {
        await expect(page.locator(".app-sider .ant-menu-item-selected")).toHaveAttribute(
          "aria-label",
          `${label} · 仅桌面版`,
        );
      }
    }

    // The apply explain page links to its browser substitutes; picking one selects that entry.
    await openPage(page, "/apply", /投递台 · /);
    await page.locator(".onlycontent").getByRole("button", { name: "求职进度" }).click();
    await expect(page).toHaveTitle(/求职进度 · /);
    await expect(page.locator(".app-sider .ant-menu-item-selected")).toHaveAttribute(
      "aria-label",
      "求职进度",
    );

    // Space-group destinations live behind the header "我的空间" drawer; 工作台 is marked desktop-only.
    await page.locator(".toptools button[aria-label='我的空间']").click();
    const spaceDrawer = page.locator(".ant-drawer-open, .ant-drawer").first();
    await expect(spaceDrawer).toBeVisible();
    await expect(spaceDrawer.getByText("工作台").locator("..").locator(".edition")).toContainText(
      "仅桌面版",
    );
    await expect(spaceDrawer.getByText("我的资料")).toBeVisible();
    await expect(spaceDrawer.getByText("回收站")).toBeVisible();
  });

  test("theme uses the shared provider, persists locally and keeps the dark tokens readable", async ({
    page,
  }) => {
    await openApp(page, "/");
    const apiRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
    });

    await page.locator('.themebox .ant-segmented-item-label[title="深色"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("rf.theme")))
      .toBe("dark");
    const panelBg = await page
      .locator("section.panel, .onlycontent, .app-content")
      .first()
      .evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(panelBg).not.toBe("rgb(255, 255, 255)");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator(".app-brand-mark")).toBeVisible();
    await page.locator('.themebox .ant-segmented-item-label[title="浅色"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(apiRequests).toEqual([]);
  });
});

test.describe("shared mobile navigation — Chromium Android viewport", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "android-chrome", "mobile drawer assertions run on Chromium Android viewport");
  });

  test("390x844: drawer uses the shared navigation, scrolls to the end and opens explanations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/");
    await expect(page.locator(".app-sider")).toBeHidden();
    await expect(page.locator(".toptools button.preview").first()).toBeVisible();

    await page.getByTestId("menu-button").click();
    const drawer = page.getByTestId("mobile-nav-drawer");
    await expect(drawer).toBeVisible();
    const items = drawer.getByRole("menuitem");
    await expect(items).toHaveCount(21);
    await expect(drawer.locator(".edition")).toHaveCount(5);
    await expect(drawer.locator(".edition").first()).toHaveText("仅桌面版");

    const body = drawer.locator(".ant-drawer-body");
    await body.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect(drawer.getByRole("menuitem", { name: "回收站" })).toBeInViewport();

    await drawer.getByRole("menuitem", { name: /投递台/ }).click();
    await expect(page).toHaveTitle(/投递台 · /);
    await expect(page.locator("section.panel.only, .onlycontent").first()).toBeVisible();
    await expect(drawer).toBeHidden();
    await expect(page.locator('a[href^="https://"]').first()).toBeVisible();

    // The guide entry lives in the drawer footer and opens the guide drawer.
    await page.getByTestId("menu-button").click();
    await expect(drawer).toBeVisible();
    await drawer.locator(".ant-drawer-footer").getByRole("button", { name: /使用指南/ }).click();
    const guide = page.locator(".ant-drawer-open, .ant-modal-open").first();
    await expect(guide).toBeVisible();
    await expect(guide.locator(".ant-drawer-title, .ant-modal-title")).toHaveText(/使用指南/);
    await page.keyboard.press("Escape");
    await expect(guide).toBeHidden();
    await expect(drawer).toBeHidden();
  });

  test("844x390: collapsed rail keeps the shell reachable and the guide remains available", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page, "/");
    await expect(page.locator(".app-sider")).toBeVisible();
    await expect(page.locator(".app-sider")).toHaveClass(/ant-layout-sider-collapsed/);
    await expect(page.getByTestId("menu-button")).toBeHidden();
    const nav = page.locator(".app-nav-menu");
    const metrics = await nav.evaluate((node) => {
      const el = node as HTMLElement;
      return { sh: el.scrollHeight, ch: el.clientHeight, oy: getComputedStyle(el).overflowY };
    });
    expect(metrics.oy).toBe("auto");
    await expect(nav).toBeVisible();

    // In the collapsed rail the footer guide button hides; the guide stays reachable from the header menu.
    await page.locator(".toptools button[aria-label='更多选项']").click();
    await expect(page.getByRole("menuitem", { name: "使用指南" })).toBeVisible();
    await page.keyboard.press("Escape");
  });
});
