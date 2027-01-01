// SPDX-License-Identifier: Apache-2.0
/** R04 same-name job selection and R13/R14 mobile interview controls, verified in a real browser. */
import { expect, test } from "@playwright/test";
import { openApp, waitForReady } from "./helpers";

async function addJob(page: import("@playwright/test").Page, title: string, company: string) {
  await page.goto("./jobs");
  await waitForReady(page);
  await page.getByRole("button", { name: "新增岗位" }).first().click();
  await page.getByLabel("岗位名称").fill(title);
  await page.getByLabel("公司名称").fill(company);
  await page.getByRole("button", { name: "保存岗位" }).click();
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 15_000 });
}

test.describe("rework R04 / R13 / R14", () => {
  test("R04: choosing the second same-name job starts a session for that company", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop chromium only");
    test.setTimeout(180_000);
    await openApp(page);
    await addJob(page, "高级产品经理", "青山科技有限公司");
    await addJob(page, "高级产品经理", "大海科技有限公司");

    await page.goto("./interview");
    await waitForReady(page);
    const jobSelect = page.locator(".formgrid .ant-select").first();
    await jobSelect.click();
    const option = page
      .locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option")
      .filter({ hasText: "大海科技有限公司" });
    await expect(option).toBeVisible({ timeout: 10_000 });
    await option.click();
    // Both same-name options must be listed and distinguishable.
    await jobSelect.click();
    const labels = await page
      .locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option")
      .allInnerTexts();
    await page.keyboard.press("Escape");
    expect(labels.filter((item) => item.includes("高级产品经理")).length).toBe(2);
    expect(labels.some((item) => item.includes("青山科技有限公司"))).toBe(true);
    expect(labels.some((item) => item.includes("大海科技有限公司"))).toBe(true);

    await page.getByRole("button", { name: "开始模拟面试" }).click();
    const room = page.locator(".ant-modal").filter({ hasText: "文字模拟面试" });
    await expect(room).toBeVisible({ timeout: 20_000 });
    await expect(room).toContainText("大海科技有限公司", { timeout: 20_000 });
    await expect(room).not.toContainText("青山科技有限公司");
  });

  test("R13/R14: 390px interview selects are touch-sized and card heads keep padding", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "measured at a fixed 390px viewport");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, "/interview");

    const selects = page.locator(".formgrid .ant-select");
    await expect(selects.first()).toBeVisible({ timeout: 20_000 });
    const count = await selects.count();
    expect(count).toBe(7);
    const heights: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const box = await selects.nth(index).boundingBox();
      heights.push(box?.height ?? 0);
    }
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(38);

    const head = page.locator(".panelhead").first();
    const headStyle = await head.evaluate((node) => {
      const style = window.getComputedStyle(node);
      return { paddingLeft: parseFloat(style.paddingLeft), height: node.clientHeight };
    });
    expect(headStyle.paddingLeft).toBeGreaterThanOrEqual(8);
    expect(headStyle.height).toBeGreaterThanOrEqual(40);

    // Empty states use the shared EmptyState (ant-empty), not an info Alert.
    await expect(page.locator(".ant-empty").first()).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    if (process.env.REWORK_SHOT_DIR) {
      await page.screenshot({
        path: `${process.env.REWORK_SHOT_DIR}/mobile-interview-390.png`,
        fullPage: false,
      });
    }
  });

  test("R17: job detail actions preselect that exact job in interview and bank generation", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop chromium only");
    test.setTimeout(180_000);
    await openApp(page);
    await addJob(page, "高级产品经理", "青山科技有限公司");
    await addJob(page, "高级产品经理", "大海科技有限公司");

    await page.goto("./jobs");
    await waitForReady(page);
    const card = page.locator(".jobtile").filter({ hasText: "大海科技有限公司" }).first();
    await card.locator(".txt").first().click();
    const drawer = page.locator(".ant-drawer").filter({ hasText: "大海科技有限公司" });
    await expect(drawer).toBeVisible({ timeout: 15_000 });
    await drawer.getByRole("button", { name: /开始模拟面试/ }).click();
    await expect(page).toHaveURL(/interview\?tab=session&job=\d+/);
    const jobSelect = page.locator(".formgrid .ant-select").first();
    await expect(jobSelect).toContainText("大海科技有限公司", { timeout: 20_000 });
    await expect(jobSelect).not.toContainText("青山科技有限公司");

    await page.goto("./jobs");
    await waitForReady(page);
    await page
      .locator(".jobtile")
      .filter({ hasText: "大海科技有限公司" })
      .first()
      .locator(".txt")
      .first()
      .click();
    const drawer2 = page.locator(".ant-drawer").filter({ hasText: "大海科技有限公司" });
    await expect(drawer2).toBeVisible({ timeout: 15_000 });
    await drawer2.getByRole("button", { name: /据此岗位出题/ }).click();
    await expect(page).toHaveURL(/interview\?tab=bank&job=\d+/);
    const genModal = page.locator(".ant-modal").filter({ hasText: "生成题库" });
    await expect(genModal).toBeVisible({ timeout: 20_000 });
    await expect(genModal.locator(".ant-select").first()).toContainText("大海科技有限公司", {
      timeout: 20_000,
    });
  });
});
