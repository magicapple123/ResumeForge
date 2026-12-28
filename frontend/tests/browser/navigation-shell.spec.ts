// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test } from "@playwright/test";
import { openApp, openPage } from "./helpers";

const DESKTOP_NAV = [
  "首页",
  "岗位广场",
  "简历中心",
  "投递台",
  "网申填表",
  "邮件",
  "求职进度",
  "模拟面试",
  "求职助手",
  "设置",
  "我的资料",
  "收藏夹",
  "资料箱",
  "知识库",
  "工作台",
  "公司调研",
  "求职统计",
  "事实台账",
  "回收站",
  "AI 协作",
  "搜索",
];

const DESKTOP_ONLY_PATHS = [
  ["/apply", "投递台"],
  ["/webform", "网申填表"],
  ["/mail", "邮件"],
  ["/assistant", "求职助手"],
  ["/knowledge", "知识库"],
  ["/skills", "工作台"],
  ["/research", "公司调研"],
  ["/analytics", "求职统计"],
  ["/claims", "事实台账"],
] as const;

test.describe("shared shell and desktop-only navigation — desktop Chromium", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop shell assertions run on Chromium desktop");
  });

  test("sidebar reuses the full desktop navigation model and labels unsupported entries", async ({
    page,
  }) => {
    await openApp(page, "/");
    await expect(page.locator("svg.app-brand-logo")).toBeVisible();
    await expect(page.locator(".app-brand-name")).toContainText("简历通");
    await expect(page.locator(".app-brand-version")).toContainText("v2.6.6");
    await expect(page.locator(".app-brand-caption")).toContainText("AI 简历工作台");
    expect((await page.locator(".app-header").boundingBox())?.height).toBe(64);
    expect((await page.locator(".app-sider").boundingBox())?.width).toBe(216);

    const menu = page.locator(".app-sider .app-nav-menu");
    const labels = await menu.locator(".ant-menu-item").evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("aria-label") ?? ""),
    );
    expect(labels).toEqual(
      DESKTOP_NAV.map((label) =>
        DESKTOP_ONLY_PATHS.some(([, name]) => name === label)
          ? `${label} · 仅桌面版`
          : label,
      ),
    );
    await expect(menu.locator(".app-nav-desktop-only")).toHaveCount(DESKTOP_ONLY_PATHS.length);

    // Every desktop-only entry opens an explanation with concrete content and a download link.
    for (const [path, label] of DESKTOP_ONLY_PATHS) {
      await openPage(page, path, "unavailable-page");
      await expect(page.locator(".bp-page-title")).toHaveText(label);
      await expect(page.getByTestId("unavailable-purpose")).not.toBeEmpty();
      await expect(page.getByTestId("unavailable-limitation")).not.toBeEmpty();
      await expect(page.getByTestId("unavailable-alternatives")).not.toBeEmpty();
      await expect(page.getByTestId("unavailable-data-preserved")).toBeVisible();
      const download = page.getByTestId("unavailable-desktop-download");
      await expect(download).toBeVisible();
      expect(await download.getAttribute("href")).toMatch(/^https:\/\//);
      await expect(page.locator(".app-sider .ant-menu-item-selected")).toHaveAttribute(
        "aria-label",
        `${label} · 仅桌面版`,
      );
    }

    // Subroutes keep their dedicated explanation pages too.
    for (const path of ["/claims/drill", "/resumes/external"]) {
      await openPage(page, path, "unavailable-page");
      await expect(page.getByTestId("unavailable-purpose")).not.toBeEmpty();
      await expect(page.getByTestId("unavailable-limitation")).not.toBeEmpty();
      await expect(page.getByTestId("unavailable-desktop-download")).toBeVisible();
    }

    await openPage(page, "/apply", "unavailable-page");
    await page.getByTestId("unavailable-alternative-0").click();
    await expect(page.getByTestId("tracker-page")).toBeVisible();
    await expect(page.locator(".app-sider .ant-menu-item-selected")).toHaveAttribute(
      "aria-label",
      "求职进度",
    );

    // Browser-only capabilities append after the desktop model and still select correctly.
    await page.locator(".app-sider").getByRole("menuitem", { name: "搜索" }).click();
    await expect(page.getByTestId("search-page")).toBeVisible();
    await expect(page.locator(".app-sider .ant-menu-item-selected")).toHaveAttribute(
      "aria-label",
      "搜索",
    );
  });

  test("theme uses the shared provider, persists locally and keeps the dark tokens readable", async ({
    page,
  }) => {
    await openApp(page, "/");
    const apiRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
    });

    await page.locator('.app-theme-switch [title="深色"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("rf.theme")))
      .toBe("dark");
    const cardBg = await page.locator(".ant-card").first().evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(cardBg).not.toBe("rgb(255, 255, 255)");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("svg.app-brand-logo")).toBeVisible();
    await page.locator('.app-theme-switch [title="浅色"]').click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    expect(apiRequests).toEqual([]);
  });
});

test.describe("shared mobile navigation — Chromium Android viewport", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "android-chrome", "mobile drawer assertions run on Chromium Android viewport");
  });

  test("390x844: drawer uses the shared desktop navigation, scrolls to the end and opens explanations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/");
    await expect(page.getByTestId("save-status")).toBeVisible();
    await expect(page.getByTestId("version-badge")).toBeVisible();
    await expect(page.getByTestId("dataset-select")).toBeVisible();
    await expect(page.locator(".app-sider")).toBeHidden();

    await page.getByTestId("menu-button").click();
    const drawer = page.getByTestId("mobile-nav-drawer");
    await expect(drawer).toBeVisible();
    const items = drawer.getByRole("menuitem");
    await expect(items).toHaveCount(DESKTOP_NAV.length);
    await expect(drawer.locator(".app-nav-desktop-only").first()).toHaveText("仅桌面版");

    const body = drawer.locator(".ant-drawer-body");
    await body.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect(drawer.getByRole("menuitem", { name: "搜索" })).toBeInViewport();

    await drawer.getByRole("menuitem", { name: /投递台/ }).click();
    await expect(page.getByTestId("unavailable-page")).toBeVisible();
    await expect(page.locator(".bp-page-title")).toHaveText("投递台");
    await expect(drawer).toBeHidden();
    await expect(page.getByTestId("unavailable-desktop-download")).toBeVisible();

    await page.getByTestId("menu-button").click();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "使用指南" }).click();
    await expect(page.getByRole("dialog", { name: "浏览器版使用说明" })).toBeVisible();
    await expect(page.getByTestId("guide-desktop-download")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("guide-desktop-download")).toBeHidden();
    await expect(drawer).toBeHidden();
  });

  test("844x390: compact rail keeps all desktop entries scrollable and the guide reachable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openApp(page, "/");
    await page.locator(".app-content").evaluate((node) => {
      (node as HTMLElement).scrollTop = 0;
    });
    await expect(page.locator(".app-sider")).toBeVisible();
    await expect(page.locator(".app-mobile-menu-button")).toBeHidden();
    const nav = page.locator(".app-nav-menu");
    const metrics = await nav.evaluate((node) => {
      const el = node as HTMLElement;
      return { sh: el.scrollHeight, ch: el.clientHeight };
    });
    expect(metrics.sh).toBeGreaterThan(metrics.ch);
    await nav.evaluate((node) => {
      (node as HTMLElement).scrollTop = (node as HTMLElement).scrollHeight;
    });
    await expect(page.locator(".app-sider").getByRole("menuitem", { name: "搜索" })).toBeInViewport();
    await expect(page.getByTestId("browser-guide-button")).toBeVisible();
  });
});
