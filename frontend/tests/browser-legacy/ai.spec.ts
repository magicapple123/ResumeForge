// SPDX-License-Identifier: Apache-2.0
/* eslint-disable no-empty-pattern -- Playwright test callbacks destructure only the fixtures they use. */
import { expect, test } from "@playwright/test";
import { openApp, openPage, shot, waitForReady } from "./helpers";

const JD_RESULT = {
  summary: "Strong backend role",
  responsibilities: ["Build APIs"],
  requirements: ["SQL"],
  keywords: ["TypeScript"],
  risks: ["Scope"],
  questions: ["Next?"],
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "POST, OPTIONS",
};

// Controlled browser-side provider mock for the direct-mode flow: the request below is
// intercepted and fulfilled by Playwright, not a real upstream service.
const MOCK_KEY = "sk-synthetic-browser-test-123";
const MOCK_BASE = "https://mock.example.test/v1";
const MOCK_MODEL = "mock-model";

async function seedJob(page: import("@playwright/test").Page): Promise<string> {
  await openPage(page, "/jobs");
  await page.getByRole("button", { name: "手动添加" }).click();
  const modal = page.locator(".ant-modal").filter({ hasText: "手动添加岗位" }).last();
  await modal.getByLabel("岗位名称").fill("后端工程师");
  await modal.getByLabel("公司").fill("星河科技");
  await modal.getByLabel("岗位描述").fill("Build reliable APIs with TypeScript and SQL.");
  await modal.getByRole("button", { name: "保存" }).click();

  const row = page.locator(".ant-table-row").filter({ hasText: "后端工程师" }).first();
  await expect(row).toHaveCount(1);
  const jobId = await row.getAttribute("data-row-key");
  expect(jobId).toBeTruthy();
  return jobId!;
}

test.describe("AI workbench", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "extended journey runs on Chromium desktop");
  });

  test("manual workflow: deep link, prompt, parse failure recovery, valid parse and history", async ({ page }, testInfo) => {
    await openApp(page);
    const jobId = await seedJob(page);
    await page.goto(`./ai?workflow=jd_analysis&jobId=${jobId}`);
    await waitForReady(page);

    // Default manual collaboration mode: the manual-only description is visible.
    await expect(page.getByText("无需密钥，自行选择发送内容")).toBeVisible();

    // Reveal the generated prompt and assert it carries the selected job's description.
    await page.getByRole("button", { name: "预览提示词" }).click();
    const prompt = page.getByLabel("提示词预览");
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveValue(/Build reliable APIs with TypeScript and SQL/);

    // Paste an unparseable answer: the error shows and the raw input is kept.
    const raw = page.getByLabel("粘贴 AI 回答");
    await raw.fill("not json");
    await page.getByRole("button", { name: "预览结果" }).click();
    await expect(page.locator(".ant-alert").filter({ visible: true })).toBeVisible();
    await expect(raw).toHaveValue("not json");

    // A valid answer parses to the result panel and saves to history automatically.
    await raw.fill(JSON.stringify(JD_RESULT));
    await page.getByRole("button", { name: "预览结果" }).click();
    const result = page.locator(".aiResult").filter({ hasText: "Strong backend role" });
    await expect(result).toHaveCount(1);

    await expect(page.locator(".aiHistory")).toContainText("后端工程师");
    await shot(page, testInfo, "ai-manual");

    // History survives a reload.
    await page.reload();
    await waitForReady(page);
    await expect(page.locator(".aiHistory")).toContainText("后端工程师");
    await expect(page.getByText("无需密钥，自行选择发送内容")).toBeVisible();
  });

  test("direct mode: remembered key, consent, mocked OpenAI request, 401 failure and key deletion", async ({ page }, testInfo) => {
    const requests: { url: string; headers: Record<string, string>; body: string }[] = [];
    let failWith401 = false;
    await page.route("**/chat/completions", async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: CORS });
        return;
      }
      requests.push({ url: request.url(), headers: request.headers(), body: request.postData() ?? "" });
      if (failWith401) {
        await route.fulfill({
          status: 401,
          headers: { ...CORS, "content-type": "application/json" },
          body: JSON.stringify({ error: { message: "invalid api key" } }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify({
          model: MOCK_MODEL,
          choices: [{ message: { role: "assistant", content: JSON.stringify(JD_RESULT) } }],
        }),
      });
    });

    await openApp(page);
    await seedJob(page);
    await page.goto("./ai?workflow=jd_analysis");
    await waitForReady(page);

    // Fill the model configuration in the global model drawer.
    await page.getByRole("button", { name: "模型配置" }).click();
    const drawer = page.locator(".ant-drawer").filter({ hasText: "模型配置" }).last();
    await drawer.getByLabel("服务地址").fill(MOCK_BASE);
    await drawer.getByLabel("模型名称").fill(MOCK_MODEL);
    await drawer.getByLabel("API 密钥").fill(MOCK_KEY);
    await drawer.locator(".ant-checkbox-wrapper", { hasText: /记住密钥/ }).click();
    await drawer.getByRole("button", { name: "保存配置" }).click();

    // Reopen to confirm the key is remembered and the input itself is empty.
    await page.getByRole("button", { name: "模型配置" }).click();
    const reopened = page.locator(".ant-drawer").filter({ hasText: "模型配置" }).last();
    const rememberedPlaceholder = await reopened.getByLabel("API 密钥").getAttribute("placeholder");
    expect(rememberedPlaceholder).toContain("已记住");
    await expect(reopened.getByLabel("API 密钥")).toHaveValue("");
    await page.keyboard.press("Escape");

    // Switch to direct mode and open the consent scope without sending anything yet.
    await page.locator(".ant-segmented-item").filter({ hasText: "模型直连" }).click();
    await page.getByRole("button", { name: "查看发送范围" }).click();
    const consent = page.locator(".ant-drawer").filter({ hasText: "确认发送范围" }).last();
    await expect(consent).toBeVisible();
    await expect(consent.locator("b").first()).toContainText(MOCK_MODEL);
    await expect(consent.locator("small").first()).toContainText(MOCK_BASE);
    expect(requests).toHaveLength(0);

    await consent.locator(".ant-checkbox-wrapper", { hasText: /允许发送以上内容/ }).click();
    await consent.getByRole("button", { name: "确认发送" }).click();
    await expect(page.locator(".aiResult").filter({ hasText: "Strong backend role" })).toHaveCount(1);

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(`${MOCK_BASE}/chat/completions`);
    expect(requests[0].headers.authorization).toBe(`Bearer ${MOCK_KEY}`);
    expect(requests[0].body).toContain("Build reliable APIs");
    expect(requests[0].body).not.toContain(MOCK_KEY);
    await shot(page, testInfo, "ai-direct");

    // Second run with the granted scope: a 401 shows as an error without leaking the key.
    failWith401 = true;
    await page.getByRole("button", { name: "查看发送范围" }).click();
    const consentAgain = page.locator(".ant-drawer").filter({ hasText: "确认发送范围" }).last();
    await consentAgain.getByRole("button", { name: "确认发送" }).click();
    await expect(consentAgain.locator(".ant-alert").filter({ visible: true })).toBeVisible();
    await expect(consentAgain.locator(".ant-alert")).not.toContainText(MOCK_KEY);
    expect(requests).toHaveLength(2);

    // v3 note: after a direct-call failure the consent scope is not cleared on cancel
    // (onCancel only aborts the request), so the drawer stays mounted; reload clears the
    // in-memory scope before the remembered-key deletion step.
    await page.reload();
    await waitForReady(page);

    // Delete the remembered key: reopen, uncheck remember, leave the key empty, save.
    await page.getByRole("button", { name: "模型配置" }).click();
    const deleteDrawer = page.locator(".ant-drawer").filter({ hasText: "模型配置" }).last();
    await deleteDrawer.locator(".ant-checkbox-wrapper", { hasText: /记住密钥/ }).click();
    await deleteDrawer.getByRole("button", { name: "保存配置" }).click();

    await page.reload();
    await waitForReady(page);
    await page.getByRole("button", { name: "模型配置" }).click();
    const afterReload = page.locator(".ant-drawer").filter({ hasText: "模型配置" }).last();
    const freshPlaceholder = await afterReload.getByLabel("API 密钥").getAttribute("placeholder");
    expect(freshPlaceholder).toContain("仅本次使用");
    await expect(afterReload).not.toContainText(MOCK_KEY);
  });
});
