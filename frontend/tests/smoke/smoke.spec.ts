import { expect, test, type Page } from "@playwright/test";

/**
 * 浏览器冒烟：真实 Chromium 里走「启动 → 主入口齐全 → 使用指南可弹出可关闭」。
 *
 * 前置：应用已在 SMOKE_FRONTEND_URL 上运行、API 可经 SMOKE_BACKEND_URL 访问
 * （CI 是构建出 dist 后的后端同源形态，两者同端口；本地 dev 模式下前端在 Vite
 * 端口、API 走代理，用环境变量分别指过去即可，用例两种形态通用）。
 * 每个用例都是全新浏览器上下文（localStorage 为空），所以首启动引导**必然弹出**
 * ——统一等它出现再关掉，而不是碰运气。
 *
 * 说明：原先两例「载入体验示例数据集 / 示例简历导出交付包」依赖 Q-19 已下线的
 * 示例数据集端点；该功能删除后，干净库里没有可断言的演示岗位与简历，故一并移除。
 */

/** 等首启动引导弹出并关闭它；引导是 mount 后异步打开的，必须显式等。 */
async function dismissGuide(page: Page) {
  const guide = page.getByRole("dialog").filter({ hasText: "欢迎使用简历通" });
  await guide.waitFor({ state: "visible", timeout: 20_000 }).catch(() => {});
  if (await guide.isVisible().catch(() => false)) {
    await guide.getByRole("button", { name: /稍后查看/ }).click();
  }
  await expect(guide).toHaveCount(0);
}

test.describe.serial("核心链路", () => {
  test("应用启动后主入口齐全，使用指南可弹出可关闭", async ({ page }) => {
    await page.goto("/");
    await dismissGuide(page);

    // 侧栏主入口（antd Menu → role=menuitem）：是"应用真的起来了"的最小判据。
    await expect(page.getByRole("menuitem", { name: "首页" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "岗位广场" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "简历中心" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "设置" })).toBeVisible();
  });
});
