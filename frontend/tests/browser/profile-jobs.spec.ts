// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { openApp, openPage, shot, waitForReady } from "./helpers";

// 1x1 transparent PNG (synthetic, no personal data).
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function saveProfileSection(page: Page, key: string): Promise<void> {
  await page.getByTestId(`profile-save-${key}`).click();
  await expect(page.getByTestId(`profile-dirty-${key}`)).toHaveCount(0);
  await expect(page.getByTestId(`profile-save-${key}`)).toBeDisabled();
}

test.describe("profile and jobs journeys", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("profile entries, photo and deep links persist across a reload", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/profile", "profile-page");

    await page.getByTestId("profile-field-basic_info.name").fill("林晓雨");
    await page.getByTestId("profile-field-basic_info.phone").fill("13800000001");
    await page.getByTestId("profile-field-basic_info.email").fill("lin.xiaoyu@example.test");
    await page.getByTestId("profile-field-basic_info.job_intention").fill("后端工程师");
    await page.getByTestId("profile-field-basic_info.city").fill("上海");
    await expect(page.getByTestId("profile-dirty-basic_info")).toBeVisible();
    await saveProfileSection(page, "basic_info");

    await page.getByTestId("profile-photo-input").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: PNG_1X1,
    });
    await expect(page.getByTestId("profile-photo-preview")).toBeVisible();
    await expect(page.getByTestId("profile-dirty-basic_info")).toBeVisible();
    await saveProfileSection(page, "basic_info");

    await page.getByTestId("profile-add-experiences").click();
    await page.getByTestId("profile-field-experiences.company").fill("星河科技");
    await page.getByTestId("profile-field-experiences.title").fill("后端工程师");
    await page.getByTestId("profile-field-experiences.start_date").fill("2022-01");
    await page.getByTestId("profile-field-experiences.end_date").fill("2024-06");
    await page
      .getByTestId("profile-field-experiences.description")
      .fill("负责订单服务与支付对账系统\n将接口延迟降低 40%");
    await saveProfileSection(page, "experiences");

    await page.getByTestId("profile-field-summary.content").fill("五年后端开发经验，专注高可用交易系统。");
    await saveProfileSection(page, "summary");
    await expect(page.getByTestId("profile-filled-count")).toContainText("已填写");

    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("profile-field-basic_info.name")).toHaveValue("林晓雨");
    await expect(page.getByTestId("profile-field-basic_info.phone")).toHaveValue("13800000001");
    await expect(page.getByTestId("profile-photo-preview")).toBeVisible();
    await expect(page.getByTestId("profile-field-experiences.company")).toHaveValue("星河科技");
    await expect(page.getByTestId("profile-field-experiences.title")).toHaveValue("后端工程师");
    await expect(page.getByTestId("profile-field-experiences.start_date")).toHaveValue("2022-01");
    await expect(page.getByTestId("profile-field-experiences.description")).toHaveValue(
      "负责订单服务与支付对账系统\n将接口延迟降低 40%",
    );
    await expect(page.getByTestId("profile-field-summary.content")).toHaveValue(
      "五年后端开发经验，专注高可用交易系统。",
    );
    await shot(page, testInfo, "profile");

    // Search-page deep link: ?section=&entry= scrolls/focuses the matching entry.
    const entryCard = page.locator('[data-testid="profile-entry-experiences"] [data-entry-id]').first();
    const entryId = await entryCard.getAttribute("data-entry-id");
    expect(entryId).toBeTruthy();
    await page.goto(`./profile?section=experiences&entry=${entryId}`);
    await waitForReady(page);
    await expect(page.getByTestId("profile-section-experiences")).toBeVisible();
    await expect(page.locator('[data-testid^="profile-entry-item-"]').first()).toBeVisible();
  });

  test("job create, favorite, filter, JSON import, soft delete, trash restore and AI deep link", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/jobs", "jobs-page");

    await page.getByTestId("jobs-create-button").click();
    await page.getByTestId("job-title-input").fill("后端工程师");
    await page.getByTestId("job-company-input").fill("星河科技");
    await page.getByTestId("job-location-input").fill("上海");
    await page.getByTestId("job-description-input").fill("负责订单系统设计与开发，要求熟悉 TypeScript 与 SQL。");
    await page.getByTestId("job-save-button").click();
    await expect(page.getByTestId("job-form-modal")).toBeHidden();
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");

    await page.getByTestId("jobs-create-button").click();
    await page.getByTestId("job-title-input").fill("前端工程师");
    await page.getByTestId("job-company-input").fill("云帆互动");
    await page.getByTestId("job-description-input").fill("负责数据看板与组件库建设。");
    await page.getByTestId("job-save-button").click();
    await expect(page.getByTestId("job-form-modal")).toBeHidden();
    await expect(page.getByTestId("jobs-list")).toContainText("前端工程师");

    const backendCard = page.locator('[data-testid^="job-card-"]').filter({ hasText: "后端工程师" });
    await expect(backendCard).toHaveCount(1);
    await backendCard.locator('[data-testid^="job-favorite-"]').click();
    await page.getByTestId("jobs-favorite-filter").click();
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");
    await expect(page.getByTestId("jobs-list")).not.toContainText("前端工程师");
    await page.getByTestId("jobs-favorite-filter").click();

    await page.getByTestId("jobs-search").fill("星河");
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");
    await expect(page.getByTestId("jobs-list")).not.toContainText("前端工程师");
    await page.getByTestId("jobs-clear-filters").click();
    await expect(page.getByTestId("jobs-list")).toContainText("前端工程师");

    // JSON import: one valid + one invalid item, showing skipped reasons.
    await page.getByTestId("jobs-import-button").click();
    await page.getByTestId("jobs-import-mode-json").click();
    await page.getByTestId("jobs-import-json").fill(
      JSON.stringify([
        { title: "数据工程师", company: "星河科技", description: "构建数据管道。" },
        { company: "缺标题公司" },
      ]),
    );
    await page.getByTestId("jobs-import-submit").click();
    await expect(page.getByTestId("jobs-import-result")).toBeVisible();
    await expect(page.getByTestId("jobs-import-skipped")).toBeVisible();
    await page.getByTestId("jobs-import-submit").click();
    await expect(page.getByTestId("jobs-list")).toContainText("数据工程师");

    // Soft delete -> trash -> restore.
    const dataCard = page.locator('[data-testid^="job-card-"]').filter({ hasText: "数据工程师" });
    await dataCard.locator('[data-testid^="job-delete-"]').click();
    await page.getByTestId("jobs-delete-confirm").click();
    await expect(page.getByTestId("jobs-list")).not.toContainText("数据工程师");
    await page.getByTestId("jobs-trash-toggle").click();
    await expect(page).toHaveURL(/view=trash/);
    const trashedCard = page.locator('[data-testid^="job-card-"]').filter({ hasText: "数据工程师" });
    await expect(trashedCard).toHaveCount(1);
    await trashedCard.locator('[data-testid^="job-restore-"]').click();
    await expect(page.locator('[data-testid^="job-card-"]').filter({ hasText: "数据工程师" })).toHaveCount(0);
    await page.getByTestId("jobs-trash-toggle").click();
    await expect(page.getByTestId("jobs-list")).toContainText("数据工程师");
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");
    await shot(page, testInfo, "jobs");

    // AI deep link carries workflow and job id.
    const card = page.locator('[data-testid^="job-card-"]').filter({ hasText: "后端工程师" });
    const jobId = (await card.getAttribute("data-testid"))!.replace("job-card-", "");
    await card.locator('[data-testid^="job-ai-analyze-"]').click();
    await waitForReady(page);
    await expect(page).toHaveURL(new RegExp(`/ai\\?workflow=jd_analysis&jobId=${jobId}$`));
    await expect(page.getByTestId("ai-page")).toBeVisible();
  });
});
