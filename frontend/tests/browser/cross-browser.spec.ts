// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { openApp, openPage, shot, waitForReady } from "./helpers";

async function saveProfile(page: Page, key: string): Promise<void> {
  await page.getByTestId(`profile-save-${key}`).click();
  await expect(page.getByTestId(`profile-dirty-${key}`)).toHaveCount(0);
  await expect(page.getByTestId(`profile-save-${key}`)).toBeDisabled();
}

test.describe("cross-browser and mobile-viewport journey", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name === "chromium-desktop", "Chromium runs the extended journeys");
  });

  test("core data journey works and key pages fit in Firefox, WebKit and mobile viewports", async ({ page }, testInfo) => {
    await openApp(page);

    // Profile
    await openPage(page, "/profile", "profile-page");
    await page.getByTestId("profile-field-basic_info.name").fill("跨端用户");
    await page.getByTestId("profile-field-basic_info.phone").fill("13900000003");
    await page.getByTestId("profile-field-basic_info.job_intention").fill("后端工程师");
    await saveProfile(page, "basic_info");
    await page.getByTestId("profile-add-experiences").click();
    await page.getByTestId("profile-field-experiences.company").fill("星河科技");
    await page.getByTestId("profile-field-experiences.title").fill("后端工程师");
    await saveProfile(page, "experiences");
    await page.getByTestId("profile-field-summary.content").fill("跨端验证用合成资料。");
    await saveProfile(page, "summary");
    await shot(page, testInfo, "profile");

    // Jobs
    await openPage(page, "/jobs", "jobs-page");
    await page.getByTestId("jobs-create-button").click();
    await page.getByTestId("job-title-input").fill("跨端测试岗位");
    await page.getByTestId("job-company-input").fill("星河科技");
    await page.getByTestId("job-description-input").fill("负责跨端验证与接口测试。");
    await page.getByTestId("job-save-button").click();
    await expect(page.getByTestId("jobs-list")).toContainText("跨端测试岗位");
    await shot(page, testInfo, "jobs");

    // Resumes
    await openPage(page, "/resumes", "resumes-page");
    await page.getByTestId("resumes-create-button").click();
    await page.getByTestId("resume-title-input").fill("跨端简历");
    await page.getByTestId("resume-save-button").click();
    const resumeCard = page.locator('[data-testid^="resume-card-"]').filter({ hasText: "跨端简历" });
    await expect(resumeCard).toHaveCount(1);
    await shot(page, testInfo, "resumes");
    await resumeCard.locator('[data-testid^="resume-preview-"]').click();
    await expect(page.getByTestId("resume-preview-document")).toContainText("跨端用户");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("resume-preview-document")).toBeHidden();

    // Tracker
    await openPage(page, "/tracker", "tracker-page");
    await page.getByTestId("tracker-add-track").click();
    await page.getByTestId("track-company-input").fill("星河科技");
    await page.getByTestId("track-title-input").fill("跨端测试岗位");
    await page.getByTestId("track-save-button").click();
    await expect(page.locator('[data-testid^="track-card-"]').filter({ hasText: "星河科技" })).toHaveCount(1);
    await shot(page, testInfo, "tracker");

    // Interview
    await openPage(page, "/interview", "interview-page");
    await page.getByTestId("interview-tab-records").click();
    await page.getByTestId("record-add-button").click();
    await page.getByTestId("record-title-input").fill("跨端面试记录");
    await page.getByTestId("record-company-input").fill("星河科技");
    await page.getByTestId("record-save-button").click();
    await expect(page.locator('[data-testid^="record-card-"]').filter({ hasText: "跨端面试记录" })).toHaveCount(1);
    await shot(page, testInfo, "interview");

    // Materials
    await openPage(page, "/materials", "materials-page");
    await page.getByTestId("materials-upload-input").setInputFiles({
      name: "cross-browser.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic cross-browser attachment.\n"),
    });
    await expect(page.locator('[data-testid^="materials-row-"]').filter({ hasText: "cross-browser.txt" })).toHaveCount(1);
    await shot(page, testInfo, "materials");

    // Search across local records
    await openPage(page, "/search?q=星河", "search-page");
    await expect(page.getByTestId("search-group-job")).toBeVisible();
    await expect(page.getByTestId("search-group-profile")).toBeVisible();
    await shot(page, testInfo, "search");

    // AI workspace (empty context) and settings
    await openPage(page, "/ai", "ai-page");
    await expect(page.getByTestId("ai-config-card")).toBeVisible();
    await expect(page.getByTestId("ai-workflow-card")).toBeVisible();
    await shot(page, testInfo, "ai");
    await openPage(page, "/settings", "settings-page");
    await expect(page.getByTestId("settings-backup-card")).toBeVisible();
    await shot(page, testInfo, "settings");

    // Home dashboard and a reload confirm persistence in this engine.
    await page.goto("./");
    await expect(page.getByTestId("home-page")).toBeVisible();
    await expect(page.getByTestId("home-stat-jobs")).toContainText("1");
    await shot(page, testInfo, "home");
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("home-stat-resumes")).toContainText("1");
    await openPage(page, "/jobs", "jobs-page");
    await expect(page.getByTestId("jobs-list")).toContainText("跨端测试岗位");
    await openPage(page, "/profile", "profile-page");
    await expect(page.getByTestId("profile-field-basic_info.name")).toHaveValue("跨端用户");
  });
});
