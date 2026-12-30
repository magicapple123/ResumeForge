// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Page } from "@playwright/test";
import { openApp, openPage, shot, waitForReady } from "./helpers";

/** Switch a profile section on desktop (subnav) or mobile (section select). */
async function selectProfileSection(page: Page, name: string) {
  const navButton = page.locator("nav.subnav button", { hasText: name }).first();
  if (await navButton.count()) {
    await navButton.click();
    return;
  }
  await page.getByLabel("切换分区").click();
  await page.locator(".ant-select-item-option", { hasText: name }).click();
}

async function addJob(page: Page, title: string, company: string, description: string) {
  await openPage(page, "/jobs");
  await page.getByRole("button", { name: "手动添加" }).click();
  const modal = page.locator(".ant-modal").filter({ hasText: "手动添加岗位" }).last();
  await modal.getByLabel("岗位名称").fill(title);
  await modal.getByLabel("公司").fill(company);
  await modal.getByLabel("岗位描述").fill(description);
  await modal.getByRole("button", { name: "保存" }).click();
  const row = page.locator(".ant-table-row, .listtile").filter({ hasText: title });
  await expect(row.first()).toBeVisible();
}

test.describe("Cross-browser core journey", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name === "chromium-desktop", "core journey runs on the non-Chromium projects");
  });

  test("profile, jobs, resumes, tracker, interview, materials, search, ai, settings and home persist after reload", async ({ page }, testInfo) => {
    await openApp(page);

    // Profile: basic info, one experience entry, summary.
    await openPage(page, "/profile");
    await page.getByRole("button", { name: "编辑资料" }).click();
    await page.getByLabel("姓名").fill("跨端用户");
    await page.getByLabel("手机").fill("13900000003");
    await page.getByLabel("求职意向").fill("后端工程师");
    await page.getByRole("button", { name: "保存修改" }).click();

    await selectProfileSection(page, "实习/工作经历");
    await page.getByRole("button", { name: "编辑资料" }).click();
    await page.getByRole("button", { name: "添加一条" }).click();
    await page.getByLabel("公司/机构").fill("星河科技");
    await page.getByLabel("职位/角色").fill("后端工程师");
    await page.getByRole("button", { name: "保存修改" }).click();

    await selectProfileSection(page, "个人总结/自我评价");
    await page.getByRole("button", { name: "编辑资料" }).click();
    await page.getByLabel("正文").fill("跨端验证用合成资料。");
    await page.getByRole("button", { name: "保存修改" }).click();

    // Jobs.
    await addJob(page, "跨端测试岗位", "星河科技", "Cross-browser fixture job description.");

    // Resume: title + header name, save to the resume center, preview shows the name.
    await openPage(page, "/resumes");
    await page.getByRole("button", { name: "新建简历" }).first().click();
    const wbSave = page.getByRole("button", { name: /保存到简历中心|^保存$/ });
    await wbSave.first().waitFor();
    await page.getByLabel("简历标题").fill("跨端简历");
    await page.getByLabel("姓名").fill("跨端用户");
    await wbSave.first().click();
    await expect(page.getByText("已保存到简历中心")).toBeVisible();

    await openPage(page, "/resumes");
    const resumeRow = page.locator(".ant-table-row, .listtile").filter({ hasText: "跨端简历" }).first();
    await expect(resumeRow).toBeVisible();
    await resumeRow.getByRole("button", { name: "预览" }).click();
    const visiblePaper = page.locator("article.rfpaper:not(.measure)").first();
    await visiblePaper.waitFor();
    await expect(visiblePaper).toContainText("跨端用户");
    await shot(page, testInfo, "cross-browser-resume-preview");
    await page.goto("./resumes");
    await waitForReady(page);

    // Tracker.
    await openPage(page, "/tracker");
    await page.getByRole("button", { name: "添加投递" }).first().click();
    const trackModal = page.locator(".ant-modal").filter({ hasText: "添加投递" }).last();
    await trackModal.getByLabel("岗位名称").fill("跨端测试岗位");
    await trackModal.getByLabel("公司").fill("星河科技");
    await trackModal.getByRole("button", { name: "保存" }).click();
    await expect(page.locator(".trackrow").filter({ hasText: "星河科技" })).toBeVisible();

    // Interview record.
    await openPage(page, "/interview");
    await page.locator(".ant-segmented-item").filter({ hasText: "面试记录" }).click();
    await page.getByRole("button", { name: "添加记录" }).first().click();
    const recordModal = page.locator(".ant-modal").filter({ hasText: "添加面试记录" }).last();
    await recordModal.getByLabel("标题").fill("跨端面试记录");
    await recordModal.getByLabel("公司").fill("星河科技");
    await recordModal.getByRole("button", { name: "保存" }).click();
    const record = page.locator(".line, .panel").filter({ hasText: "跨端面试记录" });
    await expect(record.first()).toBeVisible();

    // Materials upload.
    await openPage(page, "/materials");
    await page.locator('input[type="file"]').setInputFiles({
      name: "cross-browser.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("cross-browser fixture"),
    });
    await expect(page.locator(".line").filter({ hasText: "cross-browser.txt" })).toBeVisible();

    // Search: job and profile both match the company keyword.
    await openPage(page, "/search");
    await page.getByLabel("搜索当前数据集中的岗位、简历、附件与进度").fill("星河");
    await expect(
      page.locator(".line").filter({ has: page.locator(".ant-tag", { hasText: "岗位" }) }),
    ).toBeVisible();
    await expect(
      page.locator(".line").filter({ has: page.locator(".ant-tag", { hasText: "资料" }) }),
    ).toBeVisible();

    // AI: empty history context.
    await openPage(page, "/ai");
    await expect(page.getByText("还没有保存过 AI 运行记录")).toBeVisible();

    // Settings: backup section card.
    await openPage(page, "/settings");
    await selectProfileSection(page, "全量备份");
    await expect(page.getByRole("button", { name: "导出全量备份" })).toBeVisible();

    // Home: job count, then reload and verify resume count plus persisted records.
    await openPage(page, "/");
    await expect(page.locator(".metric").filter({ hasText: "岗位总数" }).locator("strong")).toHaveText("1");

    await page.reload();
    await waitForReady(page);
    await expect(page.locator(".metric").filter({ hasText: "已生成简历" }).locator("strong")).toHaveText("1");

    await openPage(page, "/jobs");
    await expect(page.locator(".ant-table-row, .listtile").filter({ hasText: "跨端测试岗位" })).toBeVisible();
    await openPage(page, "/resumes");
    await expect(page.locator(".ant-table-row, .listtile").filter({ hasText: "跨端简历" })).toBeVisible();
    await openPage(page, "/profile");
    await page.getByRole("button", { name: "编辑资料" }).first().click();
    await expect(page.getByLabel("姓名")).toHaveValue("跨端用户");
    await shot(page, testInfo, "cross-browser-home");
  });
});
