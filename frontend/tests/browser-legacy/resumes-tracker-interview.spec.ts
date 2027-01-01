// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openApp, openPage, shot, waitForReady } from "./helpers";

/** Open a row's "更多" dropdown (v3 More primitive). */
async function openRowMore(page: Page, row: Locator): Promise<void> {
  const trigger = row.locator("button[aria-label*='更多']").first();
  await trigger.click();
  await expect(page.locator(".ant-dropdown-menu")).toBeVisible();
}

/** Pick an item from the open row dropdown by its visible label. */
async function pickDropdownItem(page: Page, label: string): Promise<void> {
  const item = page.locator(".ant-dropdown-menu-item", { hasText: label }).first();
  await expect(item).toBeVisible();
  await item.click();
}

/** Locate a resume list row that contains the given title. */
function resumeRow(page: Page, title: string): Locator {
  return page.locator("tr.ant-table-row", { hasText: title }).first();
}

/** Locate an interview card (Panel section) carrying the given heading text. */
function interviewCard(page: Page, text: string): Locator {
  return page.locator("section.panel", { hasText: text }).first();
}

/** Switch an antd Segmented control to the option carrying the given label. */
async function selectSegmented(page: Page, label: string): Promise<void> {
  await page.locator(".ant-segmented-item", { hasText: label }).first().click();
}

/**
 * Reopen the workbench export sheet. A non-print export closes the sheet immediately
 * (doExport clears the sheet), so each export must reopen it from the actionbar.
 */
async function openExportSheet(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /导出/ }).click();
  const sheet = page.locator(".ant-modal").last();
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("resumes, tracker and interview journeys", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("resume generation, structured edit, preview, exports, print, soft delete and AI polish link", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/resumes", /简历中心/);

    // Create a new resume: the workbench is a standalone frame (no main#main-content),
    // so wait on its actionbar instead of the shell readiness gate.
    await page.getByRole("button", { name: /新建简历/ }).first().click();
    await expect(page.locator(".workactions")).toBeVisible();

    // Fill the head block: title, target role/company, name and contact.
    await page.getByLabel("简历标题").fill("林晓雨-后端工程师");
    await page.getByLabel("目标岗位").fill("后端工程师");
    await page.getByLabel("目标公司").fill("星河科技");
    await page.getByLabel("姓名").fill("林晓雨");
    await page.getByLabel("联系方式").fill("lin.xiaoyu@example.test");

    // Persist the new resume to the local store.
    await page.getByRole("button", { name: /保存到简历中心/ }).click();
    await expect(page.getByRole("button", { name: /保存修改/ })).toBeVisible();

    // Back on the resume center, the saved resume appears; the row carries the stored
    // role/company meta.
    await openPage(page, "/resumes", /简历中心/);
    const card = resumeRow(page, "林晓雨-后端工程师");
    await expect(card).toBeVisible();
    await expect(card).toContainText("星河科技");

    // Open the preview frame. For a fresh empty work the rendered header mirrors only the
    // doc name/contact; target role/company are stored as meta and show in the row and JSON.
    await card.getByRole("button", { name: /预览/ }).first().click();
    await expect(page.locator(".workactions")).toBeVisible();
    const canvas = page.locator(".resume-wb-col-canvas");
    await expect(canvas).toBeVisible();
    await expect(canvas).toContainText("林晓雨");

    // Exports: HTML, Markdown and JSON each fire a real blob download with meaningful content.
    // The sheet closes after every non-print export, so it is reopened per format.
    const htmlSheet = await openExportSheet(page);
    const htmlDownload = page.waitForEvent("download");
    await htmlSheet.getByRole("button", { name: /HTML 网页/ }).click();
    const html = await htmlDownload;
    expect(html.suggestedFilename()).toMatch(/\.html$/);
    const htmlText = await readFile((await html.path())!, "utf8");
    expect(htmlText).toContain("林晓雨");

    const mdSheet = await openExportSheet(page);
    const mdDownload = page.waitForEvent("download");
    await mdSheet.getByRole("button", { name: /Markdown 文本/ }).click();
    const md = await mdDownload;
    expect(md.suggestedFilename()).toMatch(/\.md$/);
    expect(await readFile((await md.path())!, "utf8")).toContain("林晓雨");

    const jsonSheet = await openExportSheet(page);
    const jsonDownload = page.waitForEvent("download");
    await jsonSheet.getByRole("button", { name: /JSON 编辑副本/ }).click();
    const json = await jsonDownload;
    expect(json.suggestedFilename()).toMatch(/\.json$/);
    const exported = JSON.parse(await readFile((await json.path())!, "utf8"));
    expect(exported.format).toBe("resume-copy");
    expect(exported.version).toBe(2);
    expect(exported.job).toBe("后端工程师");
    expect(exported.company).toBe("星河科技");
    expect(JSON.stringify(exported)).toContain("林晓雨");
    await shot(page, testInfo, "resume-preview");

    // Print: stub window.print and drive the print sheet action; the canvas defers the
    // actual print call until the frame is visible, so poll the counter rather than assert instantly.
    await page.evaluate(() => {
      const w = window as unknown as { __printed?: number; print: () => void };
      w.__printed = 0;
      w.print = () => {
        w.__printed = (w.__printed ?? 0) + 1;
      };
    });
    const printSheet = await openExportSheet(page);
    await printSheet.getByRole("button", { name: /打印或保存为 PDF/ }).click();
    await expect
      .poll(async () => page.evaluate(() => (window as unknown as { __printed?: number }).__printed ?? 0))
      .toBe(1);

    // Close the preview frame and return to the resume center.
    await page.locator(".workactions button[aria-label*='关闭']").first().click();
    await openPage(page, "/resumes", /简历中心/);

    // Soft delete is immediate (no confirm modal in v3).
    const target = resumeRow(page, "林晓雨-后端工程师");
    await openRowMore(page, target);
    await pickDropdownItem(page, "移至已删除");
    await expect(target).toHaveCount(0);

    // Recover from the deleted view, then confirm it is back in the active list.
    await selectSegmented(page, "已删除");
    const trashed = resumeRow(page, "林晓雨-后端工程师");
    await expect(trashed).toBeVisible();
    await trashed.getByRole("button", { name: /恢复简历/ }).click();
    await expect(trashed).toHaveCount(0);

    await openPage(page, "/resumes", /简历中心/);
    await expect(resumeRow(page, "林晓雨-后端工程师")).toBeVisible();

    // AI polish deep link from the row More menu carries the resume id in the URL.
    const polished = resumeRow(page, "林晓雨-后端工程师");
    await openRowMore(page, polished);
    await pickDropdownItem(page, "AI 润色");
    // The tab label is percent-encoded in the URL; match the encoded query instead.
    await expect(page).toHaveURL(/\/ai\?tab=[^&]+&resume_id=\d+/);
  });

  test("tracker records, status history, reminders and completion", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/tracker", /求职进度/);

    // Add an application record.
    await page.getByRole("button", { name: /添加投递/ }).first().click();
    const trackModal = page.locator(".ant-modal").last();
    await expect(trackModal).toBeVisible();
    await trackModal.getByLabel("岗位名称").fill("后端工程师");
    await trackModal.getByLabel("公司", { exact: true }).fill("星河科技");
    await trackModal.getByRole("button", { name: /保存/ }).click();
    await expect(trackModal).toBeHidden();

    const trackRow = page.locator(".trackrow", { hasText: "星河科技" }).first();
    await expect(trackRow).toBeVisible();

    // Change the application status through the row's status select.
    const statusSelect = trackRow.getByRole("combobox", { name: /更新状态/ });
    await statusSelect.click();
    await page.locator(".ant-select-item-option", { hasText: "面试中" }).first().click();
    await expect(trackRow).toContainText("面试中");

    // v3 exposes no track-history drawer; the per-stage history is persisted in the store
    // but has no UI surface, so the old "history drawer" assertion is intentionally not migrated.
    await shot(page, testInfo, "tracker");

    // Add a reminder: separate date and time inputs (no single datetime-local field).
    await page.getByRole("button", { name: /添加提醒/ }).first().click();
    const reminderModal = page.locator(".ant-modal").last();
    await expect(reminderModal).toBeVisible();
    await reminderModal.getByLabel("提醒名称").fill("跟进面试结果");
    await reminderModal.getByLabel("提醒日期").fill("2026-12-30");
    await reminderModal.getByLabel("提醒时间").fill("10:00");
    await reminderModal.getByRole("button", { name: /保存/ }).click();
    await expect(reminderModal).toBeHidden();

    // Switch to the reminders tab and confirm the reminder is listed.
    await selectSegmented(page, "提醒");
    const reminderLine = page.locator(".rem.line", { hasText: "跟进面试结果" }).first();
    await expect(reminderLine).toBeVisible();

    // Mark the reminder complete through its edit drawer.
    await reminderLine.click();
    const editModal = page.locator(".ant-modal").last();
    await expect(editModal).toBeVisible();
    await editModal.getByRole("button", { name: /标记完成/ }).click();
    await expect(editModal).toBeHidden();
    await expect(page.locator(".rem.line", { hasText: "跟进面试结果" }).first()).toContainText("已完成");

    // Reload: the completed reminder persists.
    await page.reload();
    await waitForReady(page);
    await selectSegmented(page, "提醒");
    await expect(page.locator(".rem.line", { hasText: "跟进面试结果" }).first()).toContainText("已完成");
  });

  test("interview prep, experience record and review CRUD", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/interview", /模拟面试/);

    // Prep set (default tab): job title, company and one question per bank type.
    await page.getByRole("button", { name: /新建准备集/ }).first().click();
    const prepModal = page.locator(".ant-modal").last();
    await expect(prepModal).toBeVisible();
    await prepModal.getByLabel("岗位名称").fill("后端面试准备");
    await prepModal.getByLabel("公司", { exact: true }).fill("星河科技");
    await prepModal.getByLabel("基础题").fill("请介绍一次你处理线上故障的经历");
    // v3 prep modal does not expose the answer-hint field; the old hint input is not migrated.
    await prepModal.getByRole("button", { name: /保存/ }).click();
    await expect(prepModal).toBeHidden();
    await expect(interviewCard(page, "后端面试准备")).toBeVisible();

    // Experience record tab.
    await selectSegmented(page, "面试记录");
    await page.getByRole("button", { name: /添加记录/ }).first().click();
    const recordModal = page.locator(".ant-modal").last();
    await expect(recordModal).toBeVisible();
    await recordModal.getByLabel("标题").fill("星河科技后端一面");
    await recordModal.getByLabel("公司", { exact: true }).fill("星河科技");
    await recordModal.getByLabel("岗位", { exact: true }).fill("后端工程师");
    await recordModal
      .getByLabel("被问问题")
      .fill("订单系统如何保证幂等\n数据库索引如何设计");
    await recordModal.getByLabel("面试正文").fill("回答了幂等键与唯一索引方案，整体顺利。");
    await recordModal.getByRole("button", { name: /保存/ }).click();
    await expect(recordModal).toBeHidden();
    await expect(interviewCard(page, "星河科技后端一面")).toBeVisible();

    // Review tab.
    await selectSegmented(page, "面试复盘");
    await page.getByRole("button", { name: /新建复盘/ }).first().click();
    const reviewModal = page.locator(".ant-modal").last();
    await expect(reviewModal).toBeVisible();
    await reviewModal.getByLabel("公司", { exact: true }).fill("星河科技");
    await reviewModal.getByLabel("岗位", { exact: true }).fill("后端工程师");
    await reviewModal.getByLabel("面试问题").fill("订单系统如何保证幂等");
    await reviewModal.getByLabel("聚焦问题").fill("幂等键设计与重试边界");
    await reviewModal.getByLabel("要点").fill("幂等键、唯一索引、重试策略");
    await reviewModal.getByRole("button", { name: /保存/ }).click();
    await expect(reviewModal).toBeHidden();
    await expect(interviewCard(page, "后端工程师")).toBeVisible();
    await shot(page, testInfo, "interview");

    // Reload and confirm each record survives on its own tab.
    await page.reload();
    await waitForReady(page);
    await selectSegmented(page, "面试准备");
    await expect(interviewCard(page, "后端面试准备")).toBeVisible();
    await selectSegmented(page, "面试记录");
    await expect(interviewCard(page, "星河科技后端一面")).toBeVisible();
    await selectSegmented(page, "面试复盘");
    await expect(interviewCard(page, "后端工程师")).toBeVisible();
  });
});
