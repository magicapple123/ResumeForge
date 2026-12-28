// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { openApp, openPage, SHOT_DIR, shot, waitForReady } from "./helpers";

async function saveProfile(page: Page, key: string): Promise<void> {
  await page.getByTestId(`profile-save-${key}`).click();
  await expect(page.getByTestId(`profile-dirty-${key}`)).toHaveCount(0);
  await expect(page.getByTestId(`profile-save-${key}`)).toBeDisabled();
}

async function seedWorkspace(page: Page): Promise<void> {
  await openPage(page, "/profile", "profile-page");
  await page.getByTestId("profile-field-basic_info.name").fill("林晓雨");
  await page.getByTestId("profile-field-basic_info.phone").fill("13800000001");
  await page.getByTestId("profile-field-basic_info.email").fill("lin.xiaoyu@example.test");
  await page.getByTestId("profile-field-basic_info.job_intention").fill("后端工程师");
  await saveProfile(page, "basic_info");
  await page.getByTestId("profile-add-experiences").click();
  await page.getByTestId("profile-field-experiences.company").fill("星河科技");
  await page.getByTestId("profile-field-experiences.title").fill("后端工程师");
  await saveProfile(page, "experiences");
  await page.getByTestId("profile-field-summary.content").fill("五年后端开发经验，专注高可用交易系统。");
  await saveProfile(page, "summary");

  await openPage(page, "/jobs", "jobs-page");
  await page.getByTestId("jobs-create-button").click();
  await page.getByTestId("job-title-input").fill("后端工程师");
  await page.getByTestId("job-company-input").fill("星河科技");
  await page.getByTestId("job-description-input").fill("负责订单系统设计与开发，要求熟悉 TypeScript 与 SQL。");
  await page.getByTestId("job-save-button").click();
  await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");

  await openPage(page, "/resumes", "resumes-page");
  await page.getByTestId("resumes-create-button").click();
  await page.getByTestId("resume-title-input").fill("林晓雨-后端工程师");
  await page.getByTestId("resume-save-button").click();
  await expect(page.locator('[data-testid^="resume-card-"]')).toHaveCount(1);
}

test.describe("materials, search and data flows", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("materials upload, download, search and deletion", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/materials", "materials-page");
    await expect(page.getByTestId("materials-empty")).toBeVisible();

    await page.getByTestId("materials-upload-input").setInputFiles({
      name: "作品集说明.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic portfolio notes for the browser edition.\n"),
    });
    await expect(page.getByTestId("materials-upload-summary")).toBeVisible();
    const row = page.locator('[data-testid^="materials-row-"]').filter({ hasText: "作品集说明.txt" });
    await expect(row).toHaveCount(1);
    const materialId = (await row.getAttribute("data-testid"))!.replace("materials-row-", "");

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId(`materials-download-${materialId}`).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("作品集说明");
    expect(await readFile((await download.path())!, "utf8")).toContain("Synthetic portfolio notes");

    await page.getByTestId("materials-search").fill("作品集");
    await expect(page.locator('[data-testid^="materials-row-"]')).toHaveCount(1);
    await page.getByTestId("materials-search").fill("不存在的附件");
    await expect(page.getByTestId("materials-empty")).toBeVisible();
    await page.getByTestId("materials-search").fill("");
    await expect(page.locator('[data-testid^="materials-row-"]')).toHaveCount(1);
    await shot(page, testInfo, "materials");

    await page.getByTestId(`materials-delete-${materialId}`).click();
    await expect(page.getByTestId("materials-delete-dialog")).toBeVisible();
    await page.getByTestId("materials-delete-confirm").click();
    await expect(page.getByTestId("materials-empty")).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("materials-empty")).toBeVisible();
  });

  test("global search finds local records, deep-links filters and hides private profile values", async ({ page }, testInfo) => {
    await openApp(page);
    await seedWorkspace(page);
    await openPage(page, "/materials", "materials-page");
    await page.getByTestId("materials-upload-input").setInputFiles({
      name: "作品集说明.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic portfolio notes.\n"),
    });
    await expect(page.locator('[data-testid^="materials-row-"]')).toHaveCount(1);

    await openPage(page, "/search?q=星河", "search-page");
    await expect(page.getByTestId("search-group-job")).toBeVisible();
    await expect(page.getByTestId("search-group-profile")).toBeVisible();
    const jobResult = page.locator('[data-testid^="search-result-job-"]').first();
    await expect(jobResult).toBeVisible();
    await jobResult.click();
    await waitForReady(page);
    await expect(page).toHaveURL(/\/jobs\?q=/);
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");

    await openPage(page, "/search?q=作品集", "search-page");
    await expect(page.getByTestId("search-group-material")).toBeVisible();
    const materialResult = page.locator('[data-testid^="search-result-material-"]').first();
    await expect(materialResult).toBeVisible();
    await materialResult.click();
    await waitForReady(page);
    await expect(page.getByTestId("materials-page")).toBeVisible();
    await expect(page.locator('[data-testid^="materials-row-"]')).toHaveCount(1);

    await openPage(page, "/search?q=林晓雨", "search-page");
    const profileResult = page.locator('[data-testid^="search-result-profile-"]').first();
    await expect(profileResult).toBeVisible();
    await profileResult.click();
    await waitForReady(page);
    await expect(page.getByTestId("profile-page")).toBeVisible();
    await expect(page).toHaveURL(/section=basic_info/);

    // A phone number is a private field: the search must not echo its value.
    await openPage(page, "/search?q=13800000001", "search-page");
    const privateResult = page.locator('[data-testid^="search-result-profile-"]').first();
    await expect(privateResult).toBeVisible();
    await expect(privateResult).not.toContainText("13800000001");
    await expect(privateResult).toContainText("已隐藏");
    await shot(page, testInfo, "search");
  });

  test("datasets, backup export, new/replace import, recovery point and rejection without data loss", async ({ page }, testInfo) => {
    mkdirSync(SHOT_DIR, { recursive: true });
    await openApp(page);
    await seedWorkspace(page);
    await openPage(page, "/settings", "settings-page");

    // Create and switch a second dataset (stays empty), then switch back.
    await page.getByTestId("dataset-create-button").click();
    await page.getByTestId("dataset-name-input").fill("第二工作区");
    await page.waitForTimeout(200);
    await page.getByTestId("dataset-dialog-submit").click();
    await expect(page.getByTestId("settings-datasets-card")).toContainText("第二工作区");
    const secondRow = page.locator('[data-testid^="dataset-row-"]').filter({ hasText: "第二工作区" });
    const secondId = (await secondRow.getAttribute("data-testid"))!.replace("dataset-row-", "");
    await page.getByTestId(`dataset-activate-${secondId}`).click();
    await expect(page.getByTestId("dataset-select")).toContainText("第二工作区");
    await openPage(page, "/jobs", "jobs-page");
    await expect(page.getByTestId("jobs-empty")).toBeVisible();
    await openPage(page, "/settings", "settings-page");
    const mainRow = page.locator('[data-testid^="dataset-row-"]').filter({ hasText: "主数据" });
    const mainId = (await mainRow.getAttribute("data-testid"))!.replace("dataset-row-", "");
    await page.getByTestId(`dataset-activate-${mainId}`).click();
    await expect(page.getByTestId("dataset-select")).toContainText("主数据");

    // Delete the empty second dataset (keeps a recovery point) so the exported archive holds one dataset
    // and replace-import is available for the roundtrip step below.
    await page.getByTestId(`dataset-delete-${secondId}`).click();
    await expect(page.getByTestId("dataset-delete-scope")).toBeVisible();
    await page.getByTestId("dataset-delete-confirm").click();
    await expect(page.locator('[data-testid^="dataset-row-"]').filter({ hasText: "第二工作区" })).toHaveCount(0);
    await expect(page.getByTestId("settings-recovery-card")).toContainText("删除数据集前快照");

    // Export full backup (kept for the desktop roundtrip verification).
    const exportPromise = page.waitForEvent("download");
    await page.getByTestId("backup-export-button").click();
    const exported = await exportPromise;
    const exportPath = path.join(SHOT_DIR, `${testInfo.project.name}-browser-backup.zip`);
    await exported.saveAs(exportPath);
    expect((await readFile(exportPath)).byteLength).toBeGreaterThan(10_000);
    await expect(page.getByTestId("backup-history-table")).toContainText("成功");

    // Delete the only job, then restore via replace import (and a recovery point must be kept).
    await openPage(page, "/jobs", "jobs-page");
    await page.locator('[data-testid^="job-delete-"]').first().click();
    await page.getByTestId("jobs-delete-confirm").click();
    await expect(page.getByTestId("jobs-empty")).toBeVisible();
    await openPage(page, "/settings", "settings-page");
    await page.getByTestId("backup-import-input").setInputFiles(exportPath);
    await expect(page.getByTestId("backup-preview-format")).toBeVisible();
    await expect(page.getByTestId("backup-preview-shape")).toBeVisible();
    await page.getByTestId("backup-mode-replace").click();
    await expect(page.getByTestId("backup-replace-scope")).toBeVisible();
    await page.getByTestId("backup-replace-ack").click();
    await page.getByTestId("backup-import-confirm").click();
    await expect(page.getByTestId("backup-import-result")).toBeVisible();
    await openPage(page, "/jobs", "jobs-page");
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");
    await openPage(page, "/settings", "settings-page");
    await expect(page.getByTestId("settings-recovery-card")).toContainText("替换数据集前快照");
    await expect(page.locator('[data-testid^="recovery-row-"]')).not.toHaveCount(0);
    await shot(page, testInfo, "settings");

    // New-mode import creates a separate dataset without touching the active one.
    await page.getByTestId("backup-import-input").setInputFiles(exportPath);
    await expect(page.getByTestId("backup-preview-format")).toBeVisible();
    await page.getByTestId("backup-mode-new").click();
    await page.getByTestId("backup-import-name").fill("导入副本");
    await page.waitForTimeout(200);
    await page.getByTestId("backup-import-confirm").click();
    await expect(page.getByTestId("backup-import-result")).toContainText("导入副本");
    await expect(page.getByTestId("settings-datasets-card")).toContainText("导入副本");
    const switchButton = page.locator('[data-testid^="backup-switch-"]').first();
    await expect(switchButton).toBeVisible();
    await switchButton.click();
    await expect(page.getByTestId("dataset-select")).toContainText("导入副本");
    await openPage(page, "/jobs", "jobs-page");
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");
    await openPage(page, "/settings", "settings-page");
    await expect(page.getByTestId("dataset-select")).toContainText("导入副本");

    // Reject a corrupt archive and a future-format package; data stays on the active dataset.
    const badZip = path.join(SHOT_DIR, `${testInfo.project.name}-corrupt.zip`);
    await (await import("node:fs/promises")).writeFile(badZip, Buffer.from("this is not a zip archive"));
    await page.getByTestId("backup-import-input").setInputFiles(badZip);
    await expect(page.getByTestId("backup-error")).toBeVisible();
    await expect(page.getByTestId("backup-preview-format")).toBeHidden();

    const futureZip = new JSZip();
    futureZip.file(
      "manifest.json",
      JSON.stringify({
        format: 99,
        app: "ResumeForge",
        app_version: "2.6.6",
        exported_at: "2026-12-28T00:00:00Z",
        tables: {},
        api_key_included: false,
        type: "dataset",
      }),
    );
    futureZip.file("resume_forge.db", new Uint8Array([1, 2, 3]));
    const futurePath = path.join(SHOT_DIR, `${testInfo.project.name}-future.zip`);
    await (await import("node:fs/promises")).writeFile(
      futurePath,
      await futureZip.generateAsync({ type: "nodebuffer" }),
    );
    await page.getByTestId("backup-import-input").setInputFiles(futurePath);
    await expect(page.getByTestId("backup-error")).toBeVisible();
    await expect(page.getByTestId("backup-preview-format")).toBeHidden();
    await openPage(page, "/jobs", "jobs-page");
    await expect(page.getByTestId("jobs-list")).toContainText("后端工程师");
  });
});
