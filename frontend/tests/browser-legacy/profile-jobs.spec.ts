// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openApp, openPage, shot, waitForReady } from "./helpers";

// 1x1 transparent PNG (synthetic, no personal data).
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Open the job row's "更多" dropdown (v3 More primitive). */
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

/** Locate a jobs table row that contains the given job title. */
function jobRow(page: Page, title: string): Locator {
  return page.locator("tr.ant-table-row", { hasText: title }).first();
}

/** Open the manual-add job form and fill it from a scoped modal locator. */
async function createJob(
  page: Page,
  title: string,
  company: string,
  city?: string,
  description?: string,
): Promise<void> {
  await page.getByRole("button", { name: /手动添加/ }).click();
  const dlg = page.locator(".ant-modal").last();
  await expect(dlg).toBeVisible();
  await dlg.getByLabel("岗位名称").fill(title);
  await dlg.getByLabel("公司", { exact: true }).fill(company);
  if (city) await dlg.getByLabel("城市", { exact: true }).fill(city);
  if (description) await dlg.getByLabel("岗位描述").fill(description);
  await dlg.getByRole("button", { name: /保存/ }).click();
}

test.describe("profile and jobs journeys", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("profile entries, photo and deep links persist across a reload", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/profile", /我的资料/);

    // Enter editing mode for the basic info section.
    await page.getByRole("button", { name: /编辑资料/ }).click();
    await page.getByLabel("姓名").fill("林晓雨");
    await page.getByLabel("手机").fill("13800000001");
    await page.getByLabel("邮箱").fill("lin.xiaoyu@example.test");
    await page.getByLabel("求职意向").fill("后端工程师");
    await page.getByLabel("城市", { exact: true }).fill("上海");

    // Upload a synthetic photo; the hidden file input carries the profile photo.
    await page.locator("input.profilePhotoInput").setInputFiles({
      name: "avatar.png",
      mimeType: "image/png",
      buffer: PNG_1X1,
    });
    await expect(page.locator("img.portrait")).toBeVisible();

    await page.getByRole("button", { name: /保存修改/ }).click();

    // Experiences: switch to the multi-entry section, add one entry, save.
    await page.locator("nav.subnav button", { hasText: "实习/工作经历" }).click();
    await page.getByRole("button", { name: /编辑资料/ }).click();
    await page.getByRole("button", { name: /添加一条/ }).click();
    await page.getByLabel("公司/机构").fill("星河科技");
    await page.getByLabel("职位/角色").fill("后端工程师");
    await page.getByLabel("开始时间").fill("2022-01");
    await page.getByLabel("结束时间").fill("2024-06");
    await page
      .getByLabel("工作内容")
      .fill("负责订单服务与支付对账系统\n将接口延迟降低 40%");
    await page.getByRole("button", { name: /保存修改/ }).click();

    // Summary: free-text personal summary.
    await page.locator("nav.subnav button", { hasText: "个人总结/自我评价" }).click();
    await page.getByRole("button", { name: /编辑资料/ }).click();
    await page.getByLabel("正文").fill("五年后端开发经验，专注高可用交易系统。");
    await page.getByRole("button", { name: /保存修改/ }).click();

    await shot(page, testInfo, "profile-filled");

    // Reload and verify the persisted values survive a full page refresh.
    await page.reload();
    await waitForReady(page);
    await expect(page.getByLabel("姓名")).toHaveValue("林晓雨");
    await expect(page.getByLabel("手机")).toHaveValue("13800000001");
    await expect(page.getByLabel("邮箱")).toHaveValue("lin.xiaoyu@example.test");
    await expect(page.getByLabel("求职意向")).toHaveValue("后端工程师");
    await expect(page.getByLabel("城市", { exact: true })).toHaveValue("上海");
    await expect(page.locator("img.portrait")).toBeVisible();

    await page.locator("nav.subnav button", { hasText: "实习/工作经历" }).click();
    await expect(page.getByLabel("公司/机构")).toHaveValue("星河科技");
    await expect(page.getByLabel("职位/角色")).toHaveValue("后端工程师");
    await expect(page.getByLabel("工作内容")).toContainText("订单服务与支付对账");

    await page.locator("nav.subnav button", { hasText: "个人总结/自我评价" }).click();
    await expect(page.getByLabel("正文")).toHaveValue(
      "五年后端开发经验，专注高可用交易系统。",
    );

    // v3 only deep-links by section; an entry-id focus is not supported by the profile page.
    await openPage(page, "/profile?section=experiences", /我的资料/);
    await expect(page.getByLabel("公司/机构")).toHaveValue("星河科技");
  });

  test("job create, favorite, filter, JSON import, soft delete, trash restore and AI deep link", async ({ page }, testInfo) => {
    await openApp(page);
    await openPage(page, "/jobs", /岗位广场/);

    // Create the first job manually.
    await createJob(page, "后端工程师", "星河科技", "上海", "负责订单与支付后端服务");

    // Create a second job.
    await createJob(page, "前端工程师", "云帆互动");

    // Favorite the 星河科技 row from its star toggle.
    const first = jobRow(page, "后端工程师");
    await first.locator("button[aria-label*='收藏']").first().click();
    await expect(first.locator("button[aria-label*='收藏']")).toBeVisible();

    // Only show favorited jobs, then narrow the keyword filter.
    await page.getByRole("checkbox", { name: /只看收藏/ }).check();
    await expect(jobRow(page, "后端工程师")).toBeVisible();
    await expect(jobRow(page, "前端工程师")).toHaveCount(0);

    await page.getByLabel("搜索岗位、公司或城市").fill("星河");
    await expect(jobRow(page, "后端工程师")).toBeVisible();

    // JSON batch import: one valid row, one row missing the required title.
    await page.getByRole("button", { name: /导入岗位/ }).click();
    await page.locator(".ant-segmented-item", { hasText: "JSON 批量" }).click();
    await page
      .locator(".ant-modal textarea")
      .fill(
        JSON.stringify([
          { title: "数据工程师", company: "星桥数据", location: "北京" },
          { company: "缺标题公司", location: "杭州" },
        ]),
      );
    await page.getByRole("button", { name: /解析预览/ }).click();
    await expect(page.locator(".ant-modal .ant-alert")).toBeVisible();
    // The row without a title is skipped; the skipped row reports the missing required field.
    await expect(page.locator(".ant-modal .muted").filter({ hasText: "岗位名称不能为空" })).toBeVisible();
    await page.getByRole("button", { name: /确认导入/ }).click();

    await shot(page, testInfo, "jobs-imported");

    // Soft-delete the 星河科技 job through the row More menu.
    const target = jobRow(page, "后端工程师");
    await openRowMore(page, target);
    await pickDropdownItem(page, "移至回收站");
    await page
      .locator(".ant-modal-confirm, .ant-modal", { hasText: /移至回收站/ })
      .getByRole("button", { name: /移至回收站/ })
      .click();
    await expect(target).toHaveCount(0);

    // Recycle bin: restore the soft-deleted job.
    await page.getByRole("button", { name: /回收站/ }).click();
    await waitForReady(page);
    const trashed = jobRow(page, "后端工程师");
    await expect(trashed).toBeVisible();
    await trashed.getByRole("button", { name: /恢复/ }).click();
    // Wait for the restore refresh to drop the row from the trash view before navigating,
    // so the persisted mutation has settled before the next reload.
    await expect(trashed).toHaveCount(0);

    // Back to the square: the restored job reappears. Clear the favorite-only filter.
    await openPage(page, "/jobs", /岗位广场/);
    await page.getByRole("checkbox", { name: /只看收藏/ }).uncheck();
    await expect(jobRow(page, "后端工程师")).toBeVisible();

    // AI match deep link from the row More menu carries the job id in the URL.
    const second = jobRow(page, "前端工程师");
    await openRowMore(page, second);
    await pickDropdownItem(page, "AI 匹配");
    // The tab label is percent-encoded in the URL; match the encoded query instead.
    await expect(page).toHaveURL(/\/ai\?tab=[^&]+&job_id=\d+/);
  });
});
