// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openApp, openPage, shot, waitForReady } from "./helpers";

async function saveProfile(page: Page, key: string): Promise<void> {
  await page.getByTestId(`profile-save-${key}`).click();
  await expect(page.getByTestId(`profile-dirty-${key}`)).toHaveCount(0);
  await expect(page.getByTestId(`profile-save-${key}`)).toBeDisabled();
}

async function seedProfile(page: Page): Promise<void> {
  await openPage(page, "/profile", "profile-page");
  await page.getByTestId("profile-field-basic_info.name").fill("林晓雨");
  await page.getByTestId("profile-field-basic_info.phone").fill("13800000001");
  await page.getByTestId("profile-field-basic_info.email").fill("lin.xiaoyu@example.test");
  await page.getByTestId("profile-field-basic_info.job_intention").fill("后端工程师");
  await saveProfile(page, "basic_info");
  await page.getByTestId("profile-add-experiences").click();
  await page.getByTestId("profile-field-experiences.company").fill("星河科技");
  await page.getByTestId("profile-field-experiences.title").fill("后端工程师");
  await page.getByTestId("profile-field-experiences.start_date").fill("2022-01");
  await page.getByTestId("profile-field-experiences.end_date").fill("2024-06");
  await page
    .getByTestId("profile-field-experiences.description")
    .fill("负责订单服务与支付对账系统\n将接口延迟降低 40%");
  await saveProfile(page, "experiences");
  await page.getByTestId("profile-field-summary.content").fill("五年后端开发经验，专注高可用交易系统。");
  await saveProfile(page, "summary");
}

test.describe("resumes, tracker and interview journeys", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("resume generation, structured edit, preview, exports, print, soft delete and AI polish link", async ({ page }, testInfo) => {
    await openApp(page);
    await seedProfile(page);
    await openPage(page, "/resumes", "resumes-page");

    await page.getByTestId("resumes-create-button").click();
    await page.getByTestId("resume-title-input").fill("林晓雨-后端工程师");
    await page.getByTestId("resume-save-button").click();
    await expect(page.getByTestId("resumes-create-button")).toBeVisible();
    const card = page.locator('[data-testid^="resume-card-"]').filter({ hasText: "林晓雨-后端工程师" });
    await expect(card).toHaveCount(1);

    const resumeId = (await card.getAttribute("data-testid"))!.replace("resume-card-", "");
    await page.getByTestId(`resume-preview-${resumeId}`).click();
    await expect(page.getByTestId("resume-preview-document")).toBeVisible();
    await expect(page.getByTestId("resume-preview-document")).toContainText("林晓雨");
    await expect(page.getByTestId("resume-preview-document")).toContainText("星河科技");
    await expect(page.getByTestId("resume-preview-document")).toContainText("后端工程师");

    // Exports: HTML, Markdown and JSON download with meaningful content.
    const htmlDownload = page.waitForEvent("download");
    await page.getByTestId("resume-export-html").click();
    const html = await htmlDownload;
    expect(html.suggestedFilename()).toMatch(/\.html$/);
    const htmlPath = await html.path();
    const htmlText = await readFile(htmlPath!, "utf8");
    expect(htmlText).toContain("林晓雨");
    expect(htmlText).toContain("星河科技");

    const mdDownload = page.waitForEvent("download");
    await page.getByTestId("resume-export-md").click();
    const md = await mdDownload;
    expect(md.suggestedFilename()).toMatch(/\.md$/);
    expect(await readFile((await md.path())!, "utf8")).toContain("星河科技");

    const jsonDownload = page.waitForEvent("download");
    await page.getByTestId("resume-export-json").click();
    const json = await jsonDownload;
    expect(json.suggestedFilename()).toMatch(/\.json$/);
    const exported = JSON.parse(await readFile((await json.path())!, "utf8"));
    expect(exported.version).toBe(2);
    expect(JSON.stringify(exported)).toContain("林晓雨");
    await shot(page, testInfo, "resume-preview");

    // Print: the button calls window.print and renders the dedicated print root.
    await page.evaluate(() => {
      const w = window as unknown as { __printed?: number; print: () => void };
      w.__printed = 0;
      w.print = () => { w.__printed = (w.__printed ?? 0) + 1; };
    });
    await page.getByTestId("resume-print-button").click();
    await expect
      .poll(async () => page.evaluate(() => (window as unknown as { __printed?: number }).__printed ?? 0))
      .toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("resume-preview-document")).toBeHidden();

    // Structured edit.
    await page.getByTestId(`resume-edit-${resumeId}`).click();
    await page.getByTestId("resume-title-input").fill("林晓雨-后端工程师（定制版）");
    const templateSelect = page.getByTestId("resume-template-select");
    await templateSelect.click();
    await page.getByTitle("现代").click();
    await page.getByTestId("resume-save-button").click();
    await expect(page.locator('[data-testid^="resume-card-"]').filter({ hasText: "定制版" })).toHaveCount(1);
    await page.reload();
    await waitForReady(page);
    await expect(page.locator('[data-testid^="resume-card-"]').filter({ hasText: "定制版" })).toHaveCount(1);
    await shot(page, testInfo, "resumes");

    // Soft delete -> trash -> restore.
    const editedCard = page.locator('[data-testid^="resume-card-"]').filter({ hasText: "定制版" });
    await editedCard.locator('[data-testid^="resume-delete-"]').click();
    await page.getByTestId("resume-delete-confirm").click();
    await expect(page.locator('[data-testid^="resume-card-"]').filter({ hasText: "定制版" })).toHaveCount(0);
    await page.getByTestId("resume-trash-toggle").click();
    await expect(page.locator('[data-testid^="resume-restore-"]')).toHaveCount(1);
    await page.locator('[data-testid^="resume-restore-"]').click();
    await expect(page.locator('[data-testid^="resume-card-"]')).toHaveCount(0);
    await page.getByTestId("resume-trash-toggle").click();
    await expect(page.locator('[data-testid^="resume-card-"]').filter({ hasText: "定制版" })).toHaveCount(1);

    // AI polish deep link from the preview modal.
    await page.locator('[data-testid^="resume-preview-"]').first().click();
    await expect(page.getByTestId("resume-preview-document")).toBeVisible();
    await page.getByTestId("resume-ai-polish").click();
    await waitForReady(page);
    await expect(page).toHaveURL(new RegExp(`/ai\\?workflow=resume_polish&resumeId=${resumeId}$`));
    await expect(page.getByTestId("ai-page")).toBeVisible();
  });

  test("tracker records, status history, reminders and completion", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/tracker", "tracker-page");

    await page.getByTestId("tracker-add-track").click();
    await page.getByTestId("track-company-input").fill("星河科技");
    await page.getByTestId("track-title-input").fill("后端工程师");
    await page.getByTestId("track-save-button").click();
    await expect(page.getByTestId("track-form-modal")).toBeHidden();
    const trackCard = page.locator('[data-testid^="track-card-"]').filter({ hasText: "星河科技" });
    await expect(trackCard).toHaveCount(1);
    const trackId = (await trackCard.getAttribute("data-testid"))!.replace("track-card-", "");

    await page.getByTestId(`track-history-${trackId}`).click();
    await expect(page.getByTestId("track-history-drawer")).toBeVisible();
    await expect(page.getByTestId("track-history-drawer")).toContainText("星河科技");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("track-history-drawer")).toBeHidden();
    await shot(page, testInfo, "tracker");

    await page.getByTestId("tracker-add-reminder").click();
    await page.getByTestId("reminder-title-input").fill("跟进面试结果");
    await page.getByTestId("reminder-at-input").fill("2026-12-30T10:00");
    await page.getByTestId("reminder-save-button").click();
    await expect(page.getByTestId("reminder-form-modal")).toBeHidden();
    await page.getByTestId("tracker-tab-reminders").click();
    const reminderCard = page.locator('[data-testid^="reminder-card-"]').filter({ hasText: "跟进面试结果" });
    await expect(reminderCard).toHaveCount(1);
    const reminderId = (await reminderCard.getAttribute("data-testid"))!.replace("reminder-card-", "");
    await page.getByTestId(`reminder-complete-${reminderId}`).click();
    await expect(page.getByTestId(`reminder-state-${reminderId}`)).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await page.getByTestId("tracker-tab-reminders").click();
    await expect(page.locator('[data-testid^="reminder-card-"]').filter({ hasText: "跟进面试结果" })).toHaveCount(1);
  });

  test("interview prep, experience record and review CRUD", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/interview", "interview-page");

    await page.getByTestId("prep-add-button").click();
    await page.getByTestId("prep-title-input").fill("后端面试准备");
    await page.getByTestId("prep-add-question-0").click();
    await page.getByTestId("prep-question-input").first().fill("请介绍一次你处理线上故障的经历");
    await page.getByTestId("prep-answer-hint-input").first().fill("按 STAR 结构描述定位与恢复过程");
    await page.getByTestId("prep-save-button").click();
    await expect(page.locator('[data-testid^="prep-card-"]').filter({ hasText: "后端面试准备" })).toHaveCount(1);

    await page.getByTestId("interview-tab-records").click();
    await page.getByTestId("record-add-button").click();
    await page.getByTestId("record-title-input").fill("星河科技后端一面");
    await page.getByTestId("record-company-input").fill("星河科技");
    await page.getByTestId("record-position-input").fill("后端工程师");
    await page.getByTestId("record-questions-input").fill("订单系统如何保证幂等\n数据库索引如何设计");
    await page.getByTestId("record-content-input").fill("回答了幂等键与唯一索引方案，整体顺利。");
    await page.getByTestId("record-save-button").click();
    await expect(page.locator('[data-testid^="record-card-"]').filter({ hasText: "星河科技后端一面" })).toHaveCount(1);

    await page.getByTestId("interview-tab-reviews").click();
    await page.getByTestId("review-add-button").click();
    await page.getByTestId("review-company-input").fill("星河科技");
    await page.getByTestId("review-job-title-input").fill("后端工程师");
    await page.getByTestId("review-question-input").first().fill("订单系统如何保证幂等");
    await page.getByTestId("review-keypoints-input").first().fill("幂等键、唯一索引、重试策略");
    await page.getByTestId("review-save-button").click();
    await expect(page.locator('[data-testid^="review-card-"]').filter({ hasText: "星河科技" })).toHaveCount(1);
    await shot(page, testInfo, "interview");

    await page.reload();
    await waitForReady(page);
    await page.getByTestId("interview-tab-prep").click();
    await expect(page.locator('[data-testid^="prep-card-"]').filter({ hasText: "后端面试准备" })).toHaveCount(1);
    await page.getByTestId("interview-tab-records").click();
    await expect(page.locator('[data-testid^="record-card-"]').filter({ hasText: "星河科技后端一面" })).toHaveCount(1);
    await page.getByTestId("interview-tab-reviews").click();
    await expect(page.locator('[data-testid^="review-card-"]').filter({ hasText: "星河科技" })).toHaveCount(1);
  });
});
