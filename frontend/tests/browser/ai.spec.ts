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

async function seedJob(page: import("@playwright/test").Page): Promise<string> {
  await openPage(page, "/jobs", "jobs-page");
  await page.getByTestId("jobs-create-button").click();
  await page.getByTestId("job-title-input").fill("后端工程师");
  await page.getByTestId("job-company-input").fill("星河科技");
  await page
    .getByTestId("job-description-input")
    .fill("Build reliable APIs with TypeScript and SQL.");
  await page.getByTestId("job-requirements-input").fill("SQL, TypeScript");
  await page.getByTestId("job-save-button").click();
  const card = page.locator('[data-testid^="job-card-"]').filter({ hasText: "后端工程师" });
  await expect(card).toHaveCount(1);
  return (await card.getAttribute("data-testid"))!.replace("job-card-", "");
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
    await expect(page.getByTestId("ai-page")).toBeVisible();
    await expect(page.getByTestId("ai-workflow-card")).toBeVisible();

    // Switch from direct to manual collaboration through the real mode selector.
    await page.getByTestId("ai-mode-select").click();
    await page.getByTitle("手动协作").click();
    await expect(page.getByTestId("ai-run-button")).toHaveCount(0);
    await page.getByTestId("ai-generate-prompt").click();
    const prompt = page.getByTestId("ai-prompt-text");
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveValue(/Build reliable APIs with TypeScript and SQL/);

    await page.getByTestId("ai-raw-output").fill("not json");
    await page.getByTestId("ai-parse-button").click();
    await expect(page.getByTestId("ai-run-error")).toBeVisible();
    await expect(page.getByTestId("ai-raw-output")).toHaveValue("not json");

    await page.getByTestId("ai-raw-output").fill(JSON.stringify(JD_RESULT));
    await page.getByTestId("ai-parse-button").click();
    await expect(page.getByTestId("ai-result-view")).toBeVisible();
    await expect(page.getByTestId("ai-result-view")).toContainText("Strong backend role");
    await page.getByTestId("ai-action-save-history").click();
    await expect(page.getByTestId("ai-history-list")).toBeVisible();
    await expect(page.getByTestId("ai-history-list")).toContainText("后端工程师");
    await shot(page, testInfo, "ai-manual");
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("ai-history-list")).toContainText("后端工程师");
    await expect(page.getByTestId("ai-mode-desc")).toBeVisible();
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
          model: "mock-model",
          choices: [{ message: { role: "assistant", content: JSON.stringify(JD_RESULT) } }],
        }),
      });
    });

    await openApp(page);
    const jobId = await seedJob(page);
    await page.goto(`./ai?workflow=jd_analysis&jobId=${jobId}`);
    await waitForReady(page);
    await expect(page.getByTestId("ai-config-card")).toBeVisible();

    await page.getByTestId("ai-config-base-url").fill("https://mock.example.test/v1");
    await page.getByTestId("ai-config-model").fill("mock-model");
    await page.getByTestId("ai-config-api-key").fill("sk-synthetic-browser-test-123");
    await page.getByTestId("ai-config-remember-key").click();
    await page.getByTestId("ai-config-save").click();
    await expect(page.getByTestId("ai-config-key-status")).toContainText("已记住");
    await expect(page.getByTestId("ai-config-api-key")).toHaveValue("");

    await page.getByTestId("ai-run-button").click();
    await expect(page.getByTestId("ai-consent-agree")).toBeVisible();
    await expect(page.getByTestId("ai-consent-intro")).toContainText("mock-model");
    await expect(page.getByTestId("ai-consent-scopes")).toBeVisible();
    expect(requests).toHaveLength(0);
    await page.getByTestId("ai-consent-agree").click();
    await expect(page.getByTestId("ai-result-view")).toContainText("Strong backend role");
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe("https://mock.example.test/v1/chat/completions");
    expect(requests[0].headers.authorization).toBe("Bearer sk-synthetic-browser-test-123");
    expect(requests[0].body).toContain("Build reliable APIs");
    expect(requests[0].body).not.toContain("sk-synthetic-browser-test-123");
    await shot(page, testInfo, "ai-direct");

    // A second run with the same scope must not ask for consent again; a 401 is shown as an error.
    failWith401 = true;
    await page.getByTestId("ai-run-button").click();
    await expect(page.getByTestId("ai-run-error")).toBeVisible();
    await expect(page.getByTestId("ai-consent-agree")).toBeHidden();
    await expect(page.getByTestId("ai-run-error")).not.toContainText("sk-synthetic-browser-test-123");
    expect(requests).toHaveLength(2);

    await page.getByTestId("ai-config-delete-key").click();
    await page.getByRole("button", { name: "删除已记住的密钥" }).last().click();
    await expect(page.getByTestId("ai-config-key-status")).not.toContainText("已记住");
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("ai-config-key-status")).not.toContainText("已记住");
    await expect(page.getByTestId("ai-config-card")).not.toContainText("sk-synthetic-browser-test-123");
  });
});
