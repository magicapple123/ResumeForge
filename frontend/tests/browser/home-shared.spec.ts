// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { stat } from "node:fs/promises";
import { openApp, openPage, shot, waitForReady } from "./helpers";

const FIXTURE = "D:/ResumeForge/runtime/browser-verification-20261228-2320/browser-export-after-stage-a.zip";

async function importFixture(page: Page): Promise<void> {
  await openPage(page, "/settings", "settings-page");
  await page.getByTestId("backup-import-input").setInputFiles(FIXTURE);
  await page.getByTestId("backup-preview-format").waitFor({ state: "visible" });
  await page.getByTestId("backup-import-confirm").click();
  await page.getByTestId("backup-import-result").waitFor({ state: "visible" });
  await page.locator('[data-testid^="backup-switch-"]').first().click();
  await page.waitForTimeout(1200);
}

async function goHome(page: Page): Promise<void> {
  await page.goto("./");
  await page.getByTestId("home-page").waitFor({ state: "visible" });
  await waitForReady(page);
  await page.waitForTimeout(600);
}

test.describe("browser home — shared desktop composition", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "shared home journeys run on Chromium desktop");
  });

  test("empty workspace renders the shared onboarding panel, zero counts and the local-data auxiliary card", async ({
    page,
  }, testInfo) => {
    await openApp(page, "/");
    await expect(page.getByTestId("home-page")).toBeVisible();
    await expect(page.getByTestId("first-delivery-panel")).toBeVisible();
    await expect(page.getByTestId("home-stat-jobs")).toContainText("0");
    await expect(page.getByTestId("home-stat-open-jobs")).toContainText("0");
    await expect(page.getByTestId("home-stat-resumes")).toContainText("0");
    await expect(page.getByTestId("home-todos")).toContainText("补全姓名与联系方式");
    await expect(page.locator(".home-shortcut")).toHaveCount(7);
    await expect(page.locator(".home-shortcuts")).toBeVisible();
    await expect(page.getByTestId("home-backup-state")).toContainText("尚未在外部文件中保存备份");
    await expect(page.getByTestId("home-version-card")).toContainText("2.6.6-browser.");
    await expect(page.getByRole("heading", { name: "全局搜索" })).toBeVisible();
    await expect(page.getByText("最近岗位")).toBeVisible();
    await shot(page, testInfo, "home-empty");
  });

  test("imported data drives stats, reminders, calendar, local search, deep links and backup export", async ({
    page,
  }, testInfo) => {
    await openApp(page, "/");
    await importFixture(page);
    await goHome(page);

    await expect(page.getByTestId("home-stat-jobs")).toContainText("4");
    await expect(page.getByTestId("home-stat-open-jobs")).toContainText("3");
    await expect(page.getByTestId("home-stat-resumes")).toContainText("2");
    await expect(page.getByText("星桥示例科技一面准备")).toBeVisible();
    await expect(page.getByText("云杉示例网络在线测评截止")).toBeVisible();
    await expect(page.getByTestId("home-todos")).toContainText("眼下没有待办");
    await expect(page.locator(".latest-row")).toHaveCount(8);
    await shot(page, testInfo, "home-data");

    // The local calendar toggle never calls /api; it renders the same shared month grid.
    await page.getByText("月历", { exact: true }).click();
    await expect(page.locator(".calendar-view-grid")).toBeVisible();
    await expect(page.locator(".calendar-view-cell")).not.toHaveCount(0);
    await page.getByText("列表", { exact: true }).click();
    await expect(page.getByText("星桥示例科技一面准备")).toBeVisible();

    // Home global search uses the local adapter and links back into detail views.
    const search = page.getByPlaceholder("搜索岗位、简历、资料…");
    await search.fill("内容运营");
    await page.getByRole("button", { name: /搜\s*索/ }).click();
    const resultLink = page.locator(".home-search-results a").filter({ hasText: "内容运营专员" }).first();
    await expect(resultLink).toHaveAttribute("href", /\/jobs\?job_id=3$/);
    await resultLink.click();
    await expect(page.getByTestId("jobs-page")).toBeVisible();
    await expect(page.getByTestId("job-detail-modal")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("job-detail-modal")).toBeHidden();

    await goHome(page);
    const latestJob = page.locator(".latest-row").filter({ hasText: "内容运营专员" });
    await expect(latestJob).toHaveAttribute("href", /\/jobs\?job_id=3$/);
    await latestJob.click();
    await expect(page.getByTestId("job-detail-modal")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("job-detail-modal")).toBeHidden();

    await goHome(page);
    const latestResume = page.locator(".latest-row").filter({ hasText: "通用版-产品运营" });
    await expect(latestResume).toHaveAttribute("href", /\/resumes\?resume_id=2$/);
    await latestResume.click();
    await expect(page.getByTestId("resumes-page")).toBeVisible();
    await expect(page.getByTestId("resume-preview-modal")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("resume-preview-modal")).toBeHidden();

    await goHome(page);
    const latestTrack = page.locator('.latest-row[href*="/tracker?track=2"]');
    await expect(latestTrack).toHaveAttribute("href", /\/tracker\?track=2$/);
    await latestTrack.click();
    await expect(page.getByTestId("tracker-page")).toBeVisible();
    await expect(page.getByTestId("tracker-page")).toContainText("用户增长运营（校招）");
    await page.keyboard.press("Escape");

    await goHome(page);
    await expect(page.locator(".home-shortcut").filter({ hasText: "AI 协作" })).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("home-export-backup").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^resumeforge-browser-backup-.*\.zip$/);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    expect((await stat(downloadPath!)).size).toBeGreaterThan(10_000);
    await expect(page.getByTestId("home-backup-state")).toContainText("最近一次外部备份后没有新的更改");

    await page.getByTestId("home-open-notice").click();
    await expect(page.getByRole("dialog", { name: "浏览器版使用说明" })).toBeVisible();
    await expect(page.getByTestId("guide-desktop-download")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("guide-desktop-download")).toBeHidden();
  });

  test("saving state is visible while editing and the home counts refresh after a save", async ({ page }) => {
    await openApp(page, "/");
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "idle");
    await openPage(page, "/profile", "profile-page");
    await page.getByTestId("profile-field-basic_info.name").fill("保存态验证");
    await page.getByTestId("profile-field-basic_info.phone").fill("13900000004");
    await page.getByTestId("profile-save-basic_info").click();
    await expect(page.getByTestId("save-status")).toHaveAttribute("data-status", "saved");
    await expect(page.getByTestId("save-status")).toContainText("已保存到本浏览器");
    await openPage(page, "/jobs", "jobs-page");
    await page.getByTestId("jobs-create-button").click();
    await page.getByTestId("job-title-input").fill("保存态岗位");
    await page.getByTestId("job-company-input").fill("状态验证");
    await page.getByTestId("job-save-button").click();
    await goHome(page);
    await expect(page.getByTestId("home-stat-jobs")).toContainText("1");
    await expect(page.locator(".latest-row").filter({ hasText: "保存态岗位" })).toBeVisible();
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
    await expect(page.getByTestId("home-page")).toBeVisible();
    await expect(page.getByTestId("home-stat-jobs")).toContainText("0");
    await expect(page.getByTestId("home-backup-state")).toBeVisible();
    const overflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(overflow.sw).toBeLessThanOrEqual(overflow.iw + 1);
    await shot(page, testInfo, "home-empty-mobile");

    await importFixture(page);
    await goHome(page);
    await expect(page.getByTestId("home-stat-jobs")).toContainText("4");
    await expect(page.getByText("星桥示例科技一面准备")).toBeVisible();
    await expect(page.getByTestId("home-browser-local-card")).toBeVisible();
    const dataOverflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    }));
    expect(dataOverflow.sw).toBeLessThanOrEqual(dataOverflow.iw + 1);
    await shot(page, testInfo, "home-data-mobile");
  });
});
