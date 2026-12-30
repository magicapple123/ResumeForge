// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectNoOverflow, isSmallViewport, openApp, openPage, waitForReady } from "./helpers";

const ROUTES: [string, RegExp][] = [
  ["/", /首页 · 简历通/],
  ["/jobs", /岗位广场 · 简历通/],
  ["/resumes", /简历中心 · 简历通/],
  ["/profile", /我的资料 · 简历通/],
  ["/interview", /模拟面试 · 简历通/],
  ["/ai", /AI 协作 · 简历通/],
  ["/settings", /设置 · 简历通/],
];

async function createBlankResume(page: Page, title: string, name: string): Promise<void> {
  await page.goto("./resumes?new=1");
  await waitForReady(page);
  await page.getByRole("button", { name: "新建空白简历", exact: true }).first().click();
  await page.waitForSelector("text=简历内容", { timeout: 20_000 });
  await page.getByPlaceholder("填写简历标题").fill(title);
  await page.getByPlaceholder("填写姓名").fill(name);
  await page
    .locator("textarea[placeholder*='城市']")
    .fill("天津 · 138-0000-0000 · demo@example.com");
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(
    page
      .locator(".ant-message-notice")
      .filter({ hasText: /已保存/ })
      .first(),
  ).toBeVisible();
}

test.describe("ResumeForge Lite seven modules", () => {
  test("boots under the Pages subpath with PWA metadata and seven-module navigation", async ({
    page,
  }, testInfo: TestInfo) => {
    const apiRequests: string[] = [];
    const pageErrors: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await openApp(page);
    await expect(page.locator("main#main-content")).toBeVisible();
    await expect(page.getByRole("heading", { name: /欢迎使用简历通/ })).toBeVisible();
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      "href",
      "/ResumeForge/browser/manifest.webmanifest",
    );
    const meta = await page.evaluate(async () => {
      const manifest = await (await fetch("/ResumeForge/browser/manifest.webmanifest")).json();
      const version = await (await fetch("/ResumeForge/browser/browser-version.json")).json();
      return { scope: manifest.scope, start: manifest.start_url, version };
    });
    expect(meta.scope).toBe("/ResumeForge/");
    expect(meta.start).toBe("/ResumeForge/");
    expect(meta.version.flavor).toBe("browser");
    expect(meta.version.commit).toMatch(/^[0-9a-f]{7,}$/);
    for (const [route, title] of ROUTES) {
      await openPage(page, route, title);
      await expect(page.locator("main#main-content")).not.toContainText("Something went wrong");
      await expectNoOverflow(page);
    }
    if (!isSmallViewport(testInfo)) {
      const sideText = await page.locator("aside, .ant-layout-sider").first().innerText();
      for (const label of [
        "首页",
        "岗位广场",
        "简历中心",
        "我的资料",
        "模拟面试",
        "AI 协作",
        "设置",
      ]) {
        expect(sideText).toContain(label);
      }
    }
    // Removed modules must not be reachable: old deep links show the Lite desktop-only notice.
    for (const removed of ["/tracker", "/mail", "/webform", "/knowledge", "/assistant", "/trash"]) {
      await page.goto(`./${removed.replace(/^\//, "")}`);
      await waitForReady(page);
      await expect(page.locator("main#main-content")).toContainText("该功能已移至桌面完整版");
    }
    expect(apiRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("AI hub runs manual Prompt extraction, renders result and records history", async ({
    page,
  }) => {
    await openApp(page, "/ai");
    await page.getByText("招聘信息识别", { exact: true }).first().click();
    await expect(page).toHaveURL(/\/jobs\?import=1/);
    const importer = page.locator(".ant-modal").filter({ hasText: "识别招聘信息" });
    await expect(importer).toBeVisible();
    await importer
      .locator('textarea[placeholder="在此粘贴或输入内容"]')
      .fill("高级产品经理\n公司：星河科技\n地点：北京\n负责产品设计与需求分析");
    await importer.getByText("API 直连", { exact: true }).click();
    await importer.getByRole("button", { name: /用 AI 识别/ }).click();
    const runner = page.locator(".ant-modal").filter({ hasText: "粘贴模型返回的 JSON 结果" });
    await expect(runner).toBeVisible();
    await runner.locator('textarea[placeholder*="JSON"]').fill(
      JSON.stringify({
        title: "高级产品经理",
        company: "星河科技",
        location: "北京",
        salary: "25K-40K",
        job_type: "校招",
        description: "负责产品设计与需求分析",
        requirements: "本科及以上",
        tags: ["产品设计"],
      }),
    );
    await runner.getByRole("button", { name: "解析并应用结果" }).click();
    await page.locator("#lite-job-import-form").waitFor({ state: "visible", timeout: 20_000 });
    await expect(page.locator('#lite-job-import-form input[id$="title"]')).toHaveValue(
      "高级产品经理",
    );
    await expect(page.locator('#lite-job-import-form input[id$="company"]')).toHaveValue(
      "星河科技",
    );
    await page.getByRole("button", { name: "确认保存岗位" }).click();
    await expect(
      page
        .locator(".ant-message-notice")
        .filter({ hasText: /岗位已保存/ })
        .first(),
    ).toBeVisible();
    await openPage(page, "/ai", /AI 协作 · 简历通/);
    await expect(page.locator("main#main-content")).toContainText("任务历史");
    await expect(page.locator("main#main-content")).toContainText("招聘信息识别");
  });

  test("mock interview survives refresh mid-session and ends with a real report", async ({
    page,
  }) => {
    await openApp(page, "/interview");
    await page.getByRole("button", { name: "开始模拟面试" }).click();
    await expect(page).toHaveURL(/session=\d+/);
    const answer = "我负责过校园招聘产品，从需求分析到上线迭代，用数据提升了投递转化率。";
    const box = page.locator('textarea[placeholder*="输入你的回答"]');
    await box.fill(answer);
    await page.getByRole("button", { name: "提交回答" }).click();
    // 房间与报告都是 portal 到 body 的居中 Modal，断言落在弹层而不是 main#main-content。
    await expect(page.locator(".ant-modal")).toContainText("第 2 / 6 题", { timeout: 20_000 });
    await page.getByRole("button", { name: "暂停" }).click();
    await expect(page.getByRole("button", { name: "继续", exact: true })).toBeVisible();
    await expect(box).toBeDisabled();
    await page.reload();
    await waitForReady(page);
    await expect(page.locator(".ant-modal")).toContainText("第 2 / 6 题", { timeout: 20_000 });
    // 慢设备刷新时可能正好落在下一轮生成被中断的位置，界面会提供“继续生成下一轮”恢复入口。
    const resumeTurn = page.getByRole("button", { name: "继续生成下一轮" });
    if (await resumeTurn.isVisible().catch(() => false)) {
      await resumeTurn.click();
    }
    await expect(box).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "提前结束" }).click();
    await page.waitForTimeout(400);
    await page
      .getByRole("button", { name: /结束|确认结束/ })
      .last()
      .click();
    const report = page.getByRole("dialog", { name: "面试报告" });
    await expect(report).toBeVisible({ timeout: 20_000 });
    await expect(report).toContainText("对话记录");
    await expect(report).toContainText(answer);
  });

  test("resume editor saves after reload and downloads a real searchable PDF", async ({
    page,
  }, testInfo: TestInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "PDF engine verified on Chromium desktop",
    );
    await openApp(page);
    await createBlankResume(page, "测试同学-产品经理简历", "测试同学");
    await page.reload();
    await waitForReady(page);
    await expect(page.getByPlaceholder("填写简历标题")).toHaveValue("测试同学-产品经理简历");
    await expect(page.getByPlaceholder("填写姓名")).toHaveValue("测试同学");
    await page.getByRole("button", { name: "导出" }).click();
    await page.getByRole("button", { name: "预览 PDF" }).click();
    await expect(page.getByText("以下为最终 PDF 的实际页面").first()).toBeVisible({
      timeout: 60_000,
    });
    await page.waitForTimeout(1800);
    const painted = await page.evaluate(() => {
      const canvas = document.querySelector(".pdfpage canvas") as HTMLCanvasElement | null;
      if (!canvas) return 0;
      const data = canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, Math.min(canvas.height, 500)).data;
      let nonWhite = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250) nonWhite += 1;
      }
      return nonWhite;
    });
    expect(painted).toBeGreaterThan(500);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 20_000 }),
      page.getByRole("button", { name: "下载 PDF" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    const path = await download.path();
    expect(path).toBeTruthy();
    const size = (await import("node:fs")).statSync(path!).size;
    expect(size).toBeGreaterThan(2000);
  });

  test("full local backup can be exported from settings", async ({ page }, testInfo: TestInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "download verified on Chromium desktop",
    );
    await openApp(page);
    await createBlankResume(page, "备份测试简历", "备份同学");
    await page.goto("./settings");
    await waitForReady(page);
    await page.getByText("数据管理", { exact: true }).first().click();
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page
        .getByRole("button", { name: /导出.*备份/ })
        .first()
        .click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.(zip|rfbackup|json)$/i);
    const size = (await import("node:fs")).statSync((await download.path())!).size;
    expect(size).toBeGreaterThan(500);
  });

  test("mobile navigation drawer exposes the seven Lite modules", async ({
    page,
  }, testInfo: TestInfo) => {
    test.skip(!isSmallViewport(testInfo), "mobile viewport specific");
    await openApp(page);
    await expectNoOverflow(page);
    await page.getByTestId("menu-button").click();
    const drawer = page.getByTestId("mobile-nav-drawer");
    await expect(drawer).toBeVisible();
    for (const label of [
      "首页",
      "岗位广场",
      "简历中心",
      "我的资料",
      "模拟面试",
      "AI 协作",
      "设置",
    ]) {
      await expect(drawer.getByText(label, { exact: true }).first()).toBeVisible();
    }
    await drawer.getByText("岗位广场", { exact: true }).first().click();
    await expect(page).toHaveTitle(/岗位广场 · 简历通/);
    await expect(drawer).toBeHidden();
    await expectNoOverflow(page);
  });
});
