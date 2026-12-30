// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { openApp, openPage, shot, waitForReady } from "./helpers";

/**
 * Optional pre-built backup archive used to populate a rich dataset for the imported-data home
 * journeys. Provided through the BROWSER_E2E_FIXTURE_ZIP env var; when absent the dependent tests
 * skip rather than rely on a machine-specific absolute path.
 */
const FIXTURE_ZIP = process.env.BROWSER_E2E_FIXTURE_ZIP ?? "";

/** Read the strong value inside a home metric tile by its label. */
function metricValue(page: Page, label: string): Locator {
  return page.locator(".metric").filter({ hasText: label }).locator("strong");
}

/** Import the stage-a backup, then activate the imported root dataset so its records render. */
async function importFixture(page: Page): Promise<void> {
  test.skip(
    !FIXTURE_ZIP || !existsSync(FIXTURE_ZIP),
    "optional backup fixture not provided via BROWSER_E2E_FIXTURE_ZIP",
  );
  await openPage(page, "/settings?tab=全量备份", /设置 · /);
  await page.getByRole("button", { name: "导入备份" }).click();
  const drawer = page.locator(".ant-drawer").filter({ hasText: "导入备份" });
  await drawer.waitFor({ state: "visible" });
  await page.locator('input[aria-label="选择备份文件"]').setInputFiles(FIXTURE_ZIP);
  await drawer.locator('label.ant-radio-wrapper', { hasText: "作为新数据集导入" }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "确认导入" }).click();
  const switchButton = drawer.getByRole("button", { name: "切换到导入的数据集" }).first();
  await switchButton.waitFor({ state: "visible" });
  await switchButton.click();
  await page.waitForTimeout(1200);
}

async function goHome(page: Page): Promise<void> {
  await page.goto("./");
  await waitForReady(page);
  await page.waitForTimeout(600);
}

test.describe("browser home — shared desktop composition", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "shared home journeys run on Chromium desktop");
  });

  test("empty workspace renders the shared onboarding panel, zero counts and the local-data note", async ({
    page,
  }, testInfo) => {
    await openApp(page, "/");
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page.getByRole("heading", { name: /从零到第一份可交付简历/ })).toBeVisible();

    await expect(metricValue(page, "岗位总数")).toContainText("0");
    await expect(metricValue(page, "开放中岗位")).toContainText("0");
    await expect(metricValue(page, "已生成简历")).toContainText("0");

    await expect(page.locator(".panel").filter({ hasText: "近期提醒" }).getByText("暂无提醒")).toBeVisible();

    // v3 home shortcuts are the five default destinations.
    const shortcuts = page.locator(".short");
    await expect(shortcuts).toHaveCount(5);
    await expect(shortcuts.filter({ hasText: "岗位广场" })).toBeVisible();
    await expect(shortcuts.filter({ hasText: "简历中心" })).toBeVisible();
    await expect(shortcuts.filter({ hasText: "求职进度" })).toBeVisible();
    await expect(shortcuts.filter({ hasText: "模拟面试" })).toBeVisible();
    await expect(shortcuts.filter({ hasText: "AI 协作" })).toBeVisible();

    // Local-data note with the backup-management entry.
    await expect(page.locator(".footnote")).toContainText("资料仅保存在当前浏览器");
    await expect(page.locator(".footnote").getByRole("button", { name: "管理备份" })).toBeVisible();

    await shot(page, testInfo, "home-empty");
  });

  test("imported data drives stats, reminders, calendar, search deep links, recent records and backup export", async ({
    page,
  }, testInfo) => {
    await openApp(page, "/");
    await importFixture(page);
    await goHome(page);

    await expect(metricValue(page, "岗位总数")).toContainText("4");
    await expect(metricValue(page, "开放中岗位")).toContainText("3");
    await expect(metricValue(page, "已生成简历")).toContainText("2");

    await expect(page.getByText("星桥示例科技一面准备")).toBeVisible();
    await expect(page.getByText("云杉示例网络在线测评截止")).toBeVisible();

    const recentJobs = page.locator(".panel").filter({ hasText: "最近添加的岗位" });
    await expect(recentJobs.locator(".line.listlink")).toHaveCount(4);
    const recentResumes = page.locator(".panel").filter({ hasText: "最近编辑的简历" });
    await expect(recentResumes.locator(".line.listlink")).toHaveCount(2);
    await shot(page, testInfo, "home-data");

    // The calendar toggle renders the same shared month grid; switching back keeps the list.
    await page.getByText("月历", { exact: true }).click();
    await expect(page.locator(".cal")).toBeVisible();
    await expect(page.locator(".cal button")).not.toHaveCount(0);
    await page.getByText("列表", { exact: true }).click();
    await expect(page.getByText("星桥示例科技一面准备")).toBeVisible();

    // Global search lives at /search; it links back into the job detail drawer.
    await openPage(page, "/search?q=内容运营专员", /搜索 · /);
    const searchResult = page.locator('a.line').filter({ hasText: "内容运营专员" }).first();
    await expect(searchResult).toBeVisible();
    await searchResult.click();
    await waitForReady(page);
    await expect(page).toHaveURL(/\/jobs\?job_id=3$/);
    await expect(page.getByRole("dialog", { name: "岗位详情" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "岗位详情" })).toBeHidden();

    // Recent job row deep links to the same job detail drawer.
    await goHome(page);
    const latestJob = recentJobs.locator(".line.listlink").filter({ hasText: "内容运营专员" });
    await expect(latestJob).toHaveAttribute("href", /\/jobs\?job_id=3$/);
    await latestJob.click();
    await expect(page.getByRole("dialog", { name: "岗位详情" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "岗位详情" })).toBeHidden();

    // Recent resume row opens the standalone preview workbench.
    await goHome(page);
    const latestResume = recentResumes.locator(".line.listlink").filter({ hasText: "通用版-产品运营" });
    await expect(latestResume).toHaveAttribute("href", /\/resumes\/preview\?resume_id=2$/);
    await latestResume.click();
    // The standalone resume workbench renders without the shared shell, so just assert the deep link.
    await expect(page).toHaveURL(/\/resumes\/preview\?resume_id=2$/);

    // The tracker record behind the reminders stays reachable from the progress page.
    await openPage(page, "/tracker", /求职进度 · /);
    await expect(page.locator("main#main-content")).toContainText("用户增长运营（校招）");

    await openPage(page, "/", /首页 · /);
    await expect(page.locator(".short").filter({ hasText: "AI 协作" })).toBeVisible();

    // Export a full backup archive and confirm the history records a successful manual export.
    await openPage(page, "/settings?tab=全量备份", /设置 · /);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出全量备份" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^resumeforge-browser-backup-.*\.zip$/);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    expect((await stat(downloadPath!)).size).toBeGreaterThan(10_000);
    await expect(page.locator(".panel").filter({ hasText: "全量备份" })).toContainText("成功");

    // The export result drawer stays open; close it before opening the guide drawer.
    const exportDrawer = page.getByRole("dialog", { name: "导出全量备份" });
    await exportDrawer.getByRole("button", { name: "关闭" }).last().click();
    await expect(exportDrawer).toBeHidden();

    // The guide drawer opens from the header guide button and closes on Escape.
    await page.getByTestId("browser-guide-button").click();
    await expect(page.getByRole("dialog", { name: "使用指南" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "使用指南" })).toBeHidden();
  });

  test("saving state is visible while editing and the home counts refresh after a save", async ({ page }) => {
    await openApp(page, "/");
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "idle");

    await openPage(page, "/profile", /我的资料 · /);
    await page.getByRole("button", { name: "编辑资料" }).click();
    await page.locator('input#profile-name-input').fill("保存态验证");
    await page.locator('.v3-field', { hasText: "手机" }).locator("input").fill("13900000004");
    await page.getByRole("button", { name: "保存修改" }).click();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
    await expect(page.getByTestId("save-status")).toContainText("已保存到本地");

    await openPage(page, "/jobs", /岗位广场 · /);
    await page.getByRole("button", { name: "手动添加" }).click();
    await page.locator('.ant-form-item', { hasText: "岗位名称" }).locator("input").fill("保存态岗位");
    await page.locator('.ant-form-item', { hasText: "公司" }).locator("input").fill("状态验证");
    await page.getByRole("button", { name: "保存" }).click();
    // Wait for the save to commit and the row to appear before navigating home (avoids a write race).
    await expect(page.locator("main#main-content")).toContainText("保存态岗位");
    await goHome(page);
    await expect(metricValue(page, "岗位总数")).toContainText("1");
    // In a first-delivery workspace the recent-records twins are hidden, so verify the job in the list.
    await openPage(page, "/jobs", /岗位广场 · /);
    await expect(page.locator("main#main-content")).toContainText("保存态岗位");
  });
});

test.describe("browser home — narrow viewport", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "android-chrome", "narrow home journey runs on Chromium Android viewport");
  });

  test("390x844: empty and imported-data homes stay readable without horizontal overflow", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/");
    await expect(metricValue(page, "岗位总数")).toContainText("0");
    await expect(page.locator(".footnote")).toBeVisible();
    const emptyOverflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(emptyOverflow.sw).toBeLessThanOrEqual(emptyOverflow.iw + 1);
    await shot(page, testInfo, "home-empty-mobile");

    await importFixture(page);
    await goHome(page);
    await expect(metricValue(page, "岗位总数")).toContainText("4");
    await expect(page.getByText("星桥示例科技一面准备")).toBeVisible();
    const dataOverflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(dataOverflow.sw).toBeLessThanOrEqual(dataOverflow.iw + 1);
    await shot(page, testInfo, "home-data-mobile");
  });
});
