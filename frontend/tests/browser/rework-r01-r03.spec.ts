// SPDX-License-Identifier: Apache-2.0
/**
 * Rework evidence for R01 (concurrent overwrite restore), R02 (honest restore preview),
 * R03 (Lite-only source) and R06 (unsubmitted interview answer draft) in a real browser.
 */
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { openApp, waitForReady } from "./helpers";

const SHOT_DIR = process.env.REWORK_SHOT_DIR ?? "";
async function snap(page: Page, name: string): Promise<void> {
  if (!SHOT_DIR) return;
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: false });
}

async function openDataSettings(page: Page): Promise<void> {
  await page.goto("./settings");
  await waitForReady(page);
  await page.getByText("数据管理", { exact: true }).first().click();
  await expect(page.getByRole("button", { name: "导出备份" })).toBeVisible();
}

async function exportBackup(page: Page, saveName?: string): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    page.getByRole("button", { name: "导出备份" }).click(),
  ]);
  const path = await download.path();
  expect(path).toBeTruthy();
  const saveDir = process.env.REWORK_BACKUP_DIR;
  if (saveDir && saveName) await download.saveAs(`${saveDir}/${saveName}`);
  return path!;
}

async function addJob(page: Page, title: string, company: string): Promise<void> {
  await page.goto("./jobs");
  await waitForReady(page);
  await page.getByRole("button", { name: "新增岗位" }).first().click();
  await page.getByLabel("岗位名称").fill(title);
  await page.getByLabel("公司名称").fill(company);
  await page.getByRole("button", { name: "保存岗位" }).click();
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 15_000 });
}

async function uploadBackup(page: Page, dialogSelector: string, path: string): Promise<void> {
  await page.locator(`${dialogSelector} input[type=file]`).setInputFiles(path);
}

const desktopOnly = (name: string) => name === "chromium-desktop";

test.describe("rework R01-R03 restore safety", () => {
  test("R01: a job saved in another tab is never silently overwritten by restore", async ({
    page,
  }, testInfo) => {
    test.skip(!desktopOnly(testInfo.project.name), "multi-tab scenario runs on Chromium desktop");
    test.setTimeout(180_000);
    await openApp(page);
    await openDataSettings(page);
    const backupPath = await exportBackup(page);

    // Tab A: start the preview against the empty library.
    await page.getByRole("button", { name: "选择备份" }).click();
    const modal = page.locator(".ant-modal").filter({ hasText: "覆盖恢复" });
    await expect(modal).toBeVisible();
    await uploadBackup(page, ".ant-modal", backupPath);
    await expect(modal).toContainText("备份创建时间", { timeout: 30_000 });
    await expect(modal).toContainText("当前浏览器数据");
    await snap(page, "restore-preview");

    // Tab B (same browser context, same origin storage): save a job after the preview.
    const tabB = await page.context().newPage();
    await tabB.goto("./jobs");
    await waitForReady(tabB);
    await tabB.getByRole("button", { name: "新增岗位" }).first().click();
    await tabB.getByLabel("岗位名称").fill("并发新增岗位");
    await tabB.getByLabel("公司名称").fill("并发公司");
    await tabB.getByRole("button", { name: "保存岗位" }).click();
    await expect(tabB.getByText("并发新增岗位").first()).toBeVisible({ timeout: 15_000 });
    await tabB.close();

    // Tab A: confirm the overwrite; it must stop with a conflict and keep the job.
    await modal.locator(".ant-checkbox-wrapper").click();
    await expect(modal.getByRole("button", { name: "覆盖当前数据" })).toBeEnabled();
    await modal.getByRole("button", { name: "覆盖当前数据" }).click();
    await expect(modal.locator(".ant-alert-error")).toContainText("其他页面已经修改了数据", {
      timeout: 20_000,
    });
    await expect(modal.getByRole("button", { name: "覆盖当前数据" })).toBeDisabled();
    await snap(page, "restore-conflict");

    // The job written by tab B is still there after a full reload.
    await page.goto("./jobs");
    await waitForReady(page);
    await page.reload();
    await waitForReady(page);
    await expect(page.getByText("并发新增岗位").first()).toBeVisible({ timeout: 20_000 });

    // Recovery path: re-pick the same backup, see the fresh preview, confirm again
    // and the restore now succeeds (empty backup replaces the one-job library).
    await openDataSettings(page);
    await page.getByRole("button", { name: "选择备份" }).click();
    const second = page.locator(".ant-modal").filter({ hasText: "覆盖恢复" });
    await uploadBackup(page, ".ant-modal", backupPath);
    await expect(second).toContainText("备份创建时间", { timeout: 30_000 });
    const freshText = (await second.innerText()).replace(/\s+/g, " ");
    expect(freshText).toContain("岗位 1");
    await second.locator(".ant-checkbox-wrapper").click();
    await expect(second.getByRole("button", { name: "覆盖当前数据" })).toBeEnabled();
    await second.getByRole("button", { name: "覆盖当前数据" }).click();
    await expect(second.locator(".ant-alert-success")).toContainText("已恢复备份", {
      timeout: 20_000,
    });
    // The header close icon shares the accessible name "关闭" with the footer button.
    await second.locator(".ant-modal-footer").getByRole("button", { name: "关闭" }).click();
    await page.goto("./jobs");
    await waitForReady(page);
    await page.reload();
    await waitForReady(page);
    await expect(page.getByText("并发新增岗位")).toHaveCount(0);
  });

  test("R02/R03: preview shows real metadata, rejects desktop backups, and accepts a fresh Lite backup", async ({
    page,
  }, testInfo) => {
    test.skip(!desktopOnly(testInfo.project.name), "restore preview verified on Chromium desktop");
    test.setTimeout(180_000);
    await openApp(page);
    await addJob(page, "预览测试岗位", "预览公司");
    await openDataSettings(page);
    const backupPath = await exportBackup(page, "lite-backup-for-desktop.zip");

    await page.getByRole("button", { name: "选择备份" }).click();
    const modal = page.locator(".ant-modal").filter({ hasText: "覆盖恢复" });
    await uploadBackup(page, ".ant-modal", backupPath);
    await expect(modal).toContainText("备份创建时间", { timeout: 30_000 });
    const text = (await modal.innerText()).replace(/\s+/g, " ");
    expect(text).not.toContain("示例备份");
    expect(text).not.toContain("演示包");
    expect(text).toContain("当前浏览器数据");
    expect(text).toContain("备份创建时间");
    expect(text).toContain("来源版本 2.6.6");
    // Both the current library and the backup report one real job (never hard-coded).
    expect(text.split("岗位 1 简历").length - 1).toBe(2);
    expect(text).not.toContain("未知\n");

    // A desktop single-dataset backup (manifest without the Lite marker) is refused.
    const zip = await JSZip.loadAsync(readFileSync(backupPath));
    const manifest = JSON.parse(await zip.file("manifest.json")!.async("string"));
    delete manifest.source_edition;
    delete manifest.source_contract;
    zip.file("manifest.json", JSON.stringify(manifest));
    const desktopPath = `${backupPath}-desktop-style.zip`;
    const desktopBytes = await zip.generateAsync({ type: "nodebuffer" });
    (await import("node:fs")).writeFileSync(desktopPath, desktopBytes);
    await uploadBackup(page, ".ant-modal", desktopPath);
    await expect(modal.locator(".ant-alert-error")).toContainText("桌面版导出的备份", {
      timeout: 30_000,
    });
    await expect(modal.getByRole("button", { name: "覆盖当前数据" })).toBeDisabled();

    // Selecting the genuine Lite backup again restores a usable preview.
    await uploadBackup(page, ".ant-modal", backupPath);
    await expect(modal).toContainText("备份创建时间", { timeout: 30_000 });
    await expect(modal.locator(".ant-alert-error")).toHaveCount(0);
  });
});

test.describe("rework R06 interview draft", () => {
  test("unsubmitted answer survives a reload and clears after submit", async ({
    page,
  }, testInfo) => {
    test.skip(
      !desktopOnly(testInfo.project.name),
      "draft reload scenario runs on Chromium desktop",
    );
    test.setTimeout(120_000);
    await openApp(page, "/interview");
    await page.getByRole("button", { name: "开始模拟面试" }).click();
    const box = page.locator('textarea[placeholder*="输入你的回答"]');
    await expect(box).toBeVisible({ timeout: 20_000 });
    const draft = "这是一段尚未提交的回答草稿，用于验证刷新后仍能恢复。";
    await box.fill(draft);
    await page.waitForTimeout(400);
    await page.reload();
    await waitForReady(page);
    await expect(page.locator('textarea[placeholder*="输入你的回答"]')).toHaveValue(draft, {
      timeout: 20_000,
    });
    // Submitting clears the draft; after reload the next question is empty.
    await page.locator('textarea[placeholder*="输入你的回答"]').fill(draft);
    await page.getByRole("button", { name: "提交回答" }).click();
    await page.waitForTimeout(800);
    await page.reload();
    await waitForReady(page);
    const nextBox = page.locator('textarea[placeholder*="输入你的回答"]');
    await expect(nextBox).toBeVisible({ timeout: 20_000 });
    await expect(nextBox).toHaveValue("");
  });
});
