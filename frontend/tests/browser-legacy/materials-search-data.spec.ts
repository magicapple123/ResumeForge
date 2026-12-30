// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { openApp, openPage, SHOT_DIR, shot, waitForReady } from "./helpers";

const PROFILE_INTENT = "深空定向意向岗";
const PRIVATE_PHONE = "13800000001";

async function fillField(page: Page, label: string, value: string): Promise<void> {
  await page.locator(".v3-field", { hasText: label }).locator("input, textarea").first().fill(value);
}

async function switchProfileSection(page: Page, name: string): Promise<void> {
  await page.locator("nav.subnav").getByRole("button", { name }).click();
}

/** Click a dataset row's 切换; acknowledge the dirty-guard confirm if it appears. */
async function activateDatasetRow(page: Page, row: Locator): Promise<void> {
  await row.getByRole("button", { name: "切换" }).click();
  const dirtyConfirm = page.getByRole("dialog", { name: "当前有未保存的修改" });
  if (await dirtyConfirm.isVisible().catch(() => false)) {
    await dirtyConfirm.getByRole("button", { name: "放弃并切换" }).click();
  }
}

/** Seed a minimal but real workspace: basic profile, one experience entry, one summary and one job. */
async function seedWorkspace(page: Page): Promise<void> {
  await openPage(page, "/profile", /我的资料 · /);
  await page.getByRole("button", { name: "编辑资料" }).click();
  await fillField(page, "姓名", "林晓雨");
  await fillField(page, "手机", PRIVATE_PHONE);
  await fillField(page, "邮箱", "lin.xiaoyu@example.test");
  await fillField(page, "求职意向", PROFILE_INTENT);
  await page.getByRole("button", { name: "保存修改" }).click();

  await switchProfileSection(page, "实习/工作经历");
  await page.getByRole("button", { name: "编辑资料" }).click();
  await page.getByRole("button", { name: "添加一条" }).click();
  await fillField(page, "公司/机构", "星河科技");
  await fillField(page, "职位/角色", "后端工程师");
  await page.getByRole("button", { name: "保存修改" }).click();

  await switchProfileSection(page, "个人总结/自我评价");
  await page.getByRole("button", { name: "编辑资料" }).click();
  await fillField(page, "正文", "五年后端开发经验，专注高可用交易系统。");
  await page.getByRole("button", { name: "保存修改" }).click();

  await openPage(page, "/jobs", /岗位广场 · /);
  await page.getByRole("button", { name: "手动添加" }).click();
  await page.locator('.ant-form-item', { hasText: "岗位名称" }).locator("input").fill("后端工程师");
  await page.locator('.ant-form-item', { hasText: "公司" }).locator("input").fill("星河科技");
  await page.locator('.ant-form-item', { hasText: "岗位描述" }).locator("textarea").fill(
    "负责订单系统设计与开发，要求熟悉 TypeScript 与 SQL。",
  );
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.locator("main#main-content")).toContainText("后端工程师");
}

test.describe("materials, search and data flows", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("materials upload, download, search and deletion", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/materials", /资料箱 · /);
    await expect(page.locator("main#main-content").getByText("还没有附件")).toBeVisible();

    await page.locator('input[type=file]').setInputFiles({
      name: "作品集说明.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic portfolio notes for the browser edition.\n"),
    });
    const row = page.locator('a.line').filter({ hasText: "作品集说明.txt" });
    await expect(row).toHaveCount(1);

    // Open the detail drawer and download the bytes back.
    await row.click();
    await expect(page.getByRole("dialog", { name: "附件详情" })).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "下载" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain("作品集说明");
    expect(await readFile((await download.path())!, "utf8")).toContain("Synthetic portfolio notes");
    // Close the detail drawer so its mask does not block the list filters.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "附件详情" })).toBeHidden();

    // Local attachment query narrows the list; clearing restores the single row.
    await page.locator('input[aria-label="搜索附件"]').fill("作品集");
    await expect(page.locator('a.line')).toHaveCount(1);
    await page.locator('input[aria-label="搜索附件"]').fill("不存在的附件");
    await expect(page.locator("main#main-content").getByText("没有符合条件的附件")).toBeVisible();
    await page.locator('.query .ant-input-clear-icon').click();
    await expect(page.locator('a.line')).toHaveCount(1);
    await shot(page, testInfo, "materials");

    // Delete through the drawer confirm; the list empties and stays empty after reload.
    await row.click();
    await page.getByRole("button", { name: "删除" }).click();
    await expect(page.getByRole("dialog", { name: "删除附件" })).toBeVisible();
    await page
      .getByRole("dialog", { name: "删除附件" })
      .locator("button")
      .filter({ hasText: /删\s*除/ })
      .click();
    await expect(page.locator("main#main-content").getByText("还没有附件")).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await expect(page.locator("main#main-content").getByText("还没有附件")).toBeVisible();
  });

  test("global search finds local records, deep-links filters and hides private profile values", async ({
    page,
  }, testInfo) => {
    await openApp(page);
    await seedWorkspace(page);

    await openPage(page, "/materials", /资料箱 · /);
    await page.locator('input[type=file]').setInputFiles({
      name: "作品集说明.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Synthetic portfolio notes.\n"),
    });
    await expect(page.locator('a.line')).toHaveCount(1);

    // Company keyword matches both the job and the profile experience entry.
    await openPage(page, "/search?q=星河", /搜索 · /);
    const jobResult = page.locator('a.line').filter({ hasText: "后端工程师" }).first();
    await expect(jobResult).toBeVisible();
    await expect(page.locator("a.line").filter({ hasText: "资料" })).toBeVisible();
    await jobResult.click();
    await waitForReady(page);
    await expect(page).toHaveURL(/\/jobs\?job_id=/);
    await expect(page.locator("main#main-content")).toContainText("后端工程师");

    // Attachment result deep-links back to the materials box.
    await openPage(page, "/search?q=作品集", /搜索 · /);
    const materialResult = page.locator('a.line').filter({ hasText: "作品集说明.txt" }).first();
    await expect(materialResult).toBeVisible();
    await materialResult.click();
    await waitForReady(page);
    await expect(page.locator("main#main-content")).toContainText("作品集说明.txt");

    // A non-private profile field (job intention) returns a 资料 result.
    await openPage(page, `/search?q=${encodeURIComponent(PROFILE_INTENT)}`, /搜索 · /);
    const profileResult = page.locator("a.line").filter({ hasText: PROFILE_INTENT }).first();
    await expect(profileResult).toBeVisible();
    await profileResult.click();
    await waitForReady(page);
    await expect(page).toHaveURL(/\/profile/);

    // Private contact still matches and surfaces the profile card (by design), but its value must be masked from the snippet.
    await openPage(page, `/search?q=${PRIVATE_PHONE}`, /搜索 · /);
    await expect(page.locator('a.line').filter({ hasText: "资料" })).toHaveCount(1);
    await expect(page.locator("main#main-content")).not.toContainText(PRIVATE_PHONE);
    await shot(page, testInfo, "search");
  });

  test("datasets, backup export, new/replace import, recovery point and rejection without data loss", async ({
    page,
  }, testInfo) => {
    mkdirSync(SHOT_DIR, { recursive: true });
    await openApp(page);
    await seedWorkspace(page);
    await openPage(page, "/settings?tab=数据集", /设置 · /);

    // Create and switch a second (empty) dataset, then switch back to the main one.
    await page.getByRole("button", { name: "新建数据集" }).click();
    await page.locator('input[aria-label="数据集名称"]').fill("第二工作区");
    await page.getByRole("button", { name: "创建" }).click();
    const secondRow = page.locator("div.row").filter({ hasText: "第二工作区" });
    await expect(secondRow).toBeVisible();
    await activateDatasetRow(page, secondRow);
    await expect(page.getByRole("button", { name: "当前数据集" })).toContainText("第二工作区");
    await openPage(page, "/jobs", /岗位广场 · /);
    await expect(page.locator("main#main-content").getByText("还没有岗位")).toBeVisible();

    await openPage(page, "/settings?tab=数据集", /设置 · /);
    const mainRow = page.locator("div.row").filter({ hasText: "主数据" });
    await activateDatasetRow(page, mainRow);
    await expect(page.getByRole("button", { name: "当前数据集" })).toContainText("主数据");

    // Delete the empty second dataset (keeps a recovery point) so the archive holds one dataset.
    await secondRow.getByRole("button", { name: "删除" }).click();
    await expect(page.getByRole("dialog", { name: "删除数据集" })).toBeVisible();
    await page.getByRole("button", { name: "删除数据集" }).click();
    await expect(secondRow).toHaveCount(0);
    await openPage(page, "/settings?tab=恢复点", /设置 · /);
    await expect(page.locator("main#main-content")).toContainText("删除数据集前");

    // Export a full backup archive.
    await openPage(page, "/settings?tab=全量备份", /设置 · /);
    const exportPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出全量备份" }).click();
    const exported = await exportPromise;
    const exportPath = path.join(SHOT_DIR, `${testInfo.project.name}-browser-backup.zip`);
    await exported.saveAs(exportPath);
    expect((await readFile(exportPath)).byteLength).toBeGreaterThan(10_000);
    await expect(page.locator("main#main-content")).toContainText("成功");

    // Delete the only job, then restore it via replace import.
    await openPage(page, "/jobs", /岗位广场 · /);
    const jobRow = page.locator("tr.ant-table-row, .listtile").filter({ hasText: "后端工程师" }).first();
    await jobRow.locator('button[aria-label="更多操作"]').click();
    await page.getByRole("menuitem", { name: "移至回收站" }).click();
    await expect(page.getByRole("dialog", { name: "移至回收站" })).toBeVisible();
    await page.getByRole("button", { name: "移至回收站" }).click();
    await expect(page.locator("main#main-content").getByText("还没有岗位")).toBeVisible();

    await openPage(page, "/settings?tab=全量备份", /设置 · /);
    await page.getByRole("button", { name: "导入备份" }).click();
    const importDrawer = page.locator(".ant-drawer").filter({ hasText: "导入备份" });
    await importDrawer.waitFor({ state: "visible" });
    await importDrawer.locator('input[aria-label="选择备份文件"]').setInputFiles(exportPath);
    await importDrawer.locator('label.ant-radio-wrapper', { hasText: "作为新数据集导入" }).waitFor({ state: "visible" });
    await importDrawer.locator('label.ant-radio-wrapper', { hasText: "替换当前数据集" }).click();
    await importDrawer.getByRole("checkbox", { name: /已确认替换当前数据集/ }).click();
    await importDrawer.getByRole("button", { name: "确认替换" }).click();
    // Replace keeps the active dataset, so the result row shows 使用中 rather than a switch button.
    await importDrawer.locator(".ant-alert", { hasText: "已替换当前数据集" }).waitFor({ state: "visible" });
    await openPage(page, "/jobs", /岗位广场 · /);
    await expect(page.locator("main#main-content")).toContainText("后端工程师");
    await openPage(page, "/settings?tab=恢复点", /设置 · /);
    await expect(page.locator("main#main-content")).toContainText("导入替换前");
    await shot(page, testInfo, "settings");

    // New-mode import creates a separate dataset without touching the active one.
    await openPage(page, "/settings?tab=全量备份", /设置 · /);
    await page.getByRole("button", { name: "导入备份" }).click();
    await importDrawer.locator('input[aria-label="选择备份文件"]').setInputFiles(exportPath);
    await importDrawer.locator('label.ant-radio-wrapper', { hasText: "作为新数据集导入" }).waitFor({ state: "visible" });
    await importDrawer.locator('label.ant-radio-wrapper', { hasText: "作为新数据集导入" }).click();
    await importDrawer.locator('input[aria-label="新数据集名称"]').fill("导入副本");
    await importDrawer.getByRole("button", { name: "确认导入" }).click();
    await importDrawer.getByRole("button", { name: "切换到导入的数据集" }).waitFor({ state: "visible" });
    await openPage(page, "/settings?tab=数据集", /设置 · /);
    const copiedRow = page.locator("div.row").filter({ hasText: "导入副本" });
    await expect(copiedRow).toBeVisible();
    await activateDatasetRow(page, copiedRow);
    await expect(page.getByRole("button", { name: "当前数据集" })).toContainText("导入副本");
    await openPage(page, "/jobs", /岗位广场 · /);
    await expect(page.locator("main#main-content")).toContainText("后端工程师");

    // Reject a corrupt archive and a future-format package; data stays on the active dataset.
    await openPage(page, "/settings?tab=全量备份", /设置 · /);
    const badZip = path.join(SHOT_DIR, `${testInfo.project.name}-corrupt.zip`);
    await (await import("node:fs/promises")).writeFile(badZip, Buffer.from("this is not a zip archive"));
    await page.getByRole("button", { name: "导入备份" }).click();
    await importDrawer.locator('input[aria-label="选择备份文件"]').setInputFiles(badZip);
    await expect(importDrawer.locator(".ant-alert-error")).toBeVisible();
    await expect(importDrawer.locator("b")).toHaveCount(0);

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
    await importDrawer.locator('input[aria-label="选择备份文件"]').setInputFiles(futurePath);
    await expect(importDrawer.locator(".ant-alert-error")).toBeVisible();
    await expect(importDrawer.locator("b")).toHaveCount(0);
    await openPage(page, "/jobs", /岗位广场 · /);
    await expect(page.locator("main#main-content")).toContainText("后端工程师");
  });
});
