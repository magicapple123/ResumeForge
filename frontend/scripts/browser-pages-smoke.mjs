// SPDX-License-Identifier: Apache-2.0
// Minimal Chromium business smoke for the static browser build (Pages workflow gate).
// Covers launch, workbench save + reload, mobile touch scroll, and full-backup download.
import { chromium } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const baseUrl = process.env.BROWSER_SMOKE_URL || "http://127.0.0.1:4175/ResumeForge/";
const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
const target = (route) => new URL(route.replace(/^\/+/, ""), base).href;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rf-pages-smoke-"));
const errors = [];

function check(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`ok - ${message}`);
}

async function acceptOnboarding(page) {
  await page.locator("main#main-content").waitFor({ state: "visible", timeout: 20_000 });
  const dialog = page.locator(".ant-modal").filter({ hasText: "开始使用简历通" });
  if ((await dialog.count()) === 0) return;
  const checkbox = dialog.getByRole("checkbox");
  const label = dialog.locator(".ant-checkbox-wrapper");
  for (let i = 0; i < 10 && !(await checkbox.isChecked()); i += 1) {
    await label.click({ timeout: 2_000 }).catch(() => undefined);
    if (!(await checkbox.isChecked())) {
      await checkbox.check({ force: true }).catch(() => undefined);
    }
    await page.waitForTimeout(150);
  }
  check(await checkbox.isChecked(), "first-run consent can be checked");
  const enter = dialog.getByRole("button", { name: /进入工作区/ });
  check(await enter.isEnabled(), "enter button enabled after consent");
  await enter.click();
  await dialog.waitFor({ state: "hidden", timeout: 10_000 });
}

async function waitReady(page) {
  await page.locator("main#main-content").waitFor({ state: "visible", timeout: 20_000 });
  await page.waitForFunction(
    () => {
      const main = document.querySelector("main#main-content");
      return Boolean(main) && !main.querySelector(".v3-loading:not([role='alert'])");
    },
    { timeout: 20_000 },
  );
}

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));

  // 1. Launch: clean profile must reach the workspace.
  await page.goto(target("/"), { waitUntil: "domcontentloaded" });
  await acceptOnboarding(page);
  await waitReady(page);
  check(
    (await page.locator("main#main-content").innerText()).length > 20,
    "clean launch renders workspace",
  );

  // 2. Workbench: create, save, reload and confirm the saved title persists.
  await page.goto(target("resumes"), { waitUntil: "domcontentloaded" });
  await waitReady(page);
  await page
    .getByRole("button", { name: /新建简历/ })
    .first()
    .click();
  await page.getByRole("button", { name: "新建空白简历", exact: true }).first().click();
  await page.waitForSelector(".workactions", { timeout: 20_000 });
  const titleInput = page.getByPlaceholder("填写简历标题");
  await titleInput.waitFor({ state: "visible" });
  await titleInput.fill("浏览器冒烟简历");
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "保存修改" }).click();
  await page
    .locator(".ant-message-notice")
    .filter({ hasText: /已保存/ })
    .first()
    .waitFor({ state: "visible", timeout: 10_000 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".workactions", { timeout: 20_000 });
  const persistedTitle = await page.getByPlaceholder("填写简历标题").inputValue();
  check(persistedTitle === "浏览器冒烟简历", "workbench save persists across reload");

  // 3. Backup: exporting full backup produces a real ZIP download.
  await page.goto(target("settings?tab=全量备份"), { waitUntil: "domcontentloaded" });
  await waitReady(page);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 20_000 }),
    page
      .getByRole("button", { name: /导出.*备份/ })
      .first()
      .click(),
  ]);
  const zipPath = path.join(tmpDir, "backup.zip");
  await download.saveAs(zipPath);
  const zipBytes = fs.readFileSync(zipPath);
  check(
    zipBytes.length > 1000 && zipBytes.subarray(0, 2).toString() === "PK",
    "full backup downloads a ZIP",
  );
  await context.close();

  // 4. Mobile touch scroll: settings page scrolls with a synthesized touch gesture.
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "zh-CN",
    timezoneId: "Asia/Shanghai",
  });
  const mobilePage = await mobile.newPage();
  mobilePage.on("pageerror", (error) => errors.push(String(error)));
  await mobilePage.goto(target("profile"), { waitUntil: "domcontentloaded" });
  await acceptOnboarding(mobilePage);
  await waitReady(mobilePage);
  const scroll = mobilePage.locator('[data-testid="scroll-container"]');
  const before = await scroll.evaluate((el) => ({
    scrollTop: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  console.log(`mobile scroll metrics: ${JSON.stringify(before)}`);
  check(before.scrollHeight > before.clientHeight + 20, "mobile scroll pane has overflow content");
  const point = await scroll.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + Math.min(rect.height / 2, 300),
      hit:
        document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + Math.min(rect.height / 2, 300),
        )?.className || "",
    };
  });
  console.log(`mobile scroll point: ${JSON.stringify(point)}`);
  await mobilePage.mouse.move(point.x, point.y);
  await mobilePage.mouse.wheel(0, 320);
  await mobilePage.waitForTimeout(700);
  const afterTop = await scroll.evaluate((el) => el.scrollTop);
  check(afterTop > before.scrollTop, "mobile scroll advances content");
  await mobile.close();

  check(errors.length === 0, `no page errors (${errors.length})`);
  console.log("browser pages smoke passed");
} finally {
  await browser.close();
}
