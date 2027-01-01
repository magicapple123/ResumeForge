// SPDX-License-Identifier: Apache-2.0
/**
 * RE-01 / RE-02 / RE-03 on the real browser build:
 * - RE-02: pausing the text mock interview survives a reload and freezes the clock;
 * - RE-03: 3-12 fixed rounds and auto rounds drive the real room progress;
 * - RE-01: direct-API interview review against a controlled local model service
 *   (consent, cancel, success, bad-format retry, persistence across reload).
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { openApp, waitForReady } from "./helpers";

const SHOT_DIR = process.env.REWORK_SHOT_DIR ?? "";
const EVIDENCE_FILE =
  process.env.RE01_MOCK_EVIDENCE ??
  "D:/ResumeForge-Lite-Rework-Ledger/20261230-2212/evidence/re01-e2e-mock.json";
const MOCK_MODEL = "mock-review-model";
const MOCK_KEY = "sk-local-e2e-mock-key-0001";
const MATERIAL_OK =
  "MOCK_MATERIAL_E2E：面试官追问缓存一致性方案，我回答了先写数据库再删缓存，但没讲清楚并发下的延迟双删。";
const MATERIAL_BAD = "MOCK_MATERIAL_BAD：这次模型先返回非 JSON 文本，输入必须保留并可以重试。";
const MATERIAL_TOKENS = ["MOCK_MATERIAL_E2E", "MOCK_MATERIAL_BAD"];
const TITLE_OK = "E2E 直连复盘：缓存一致性";
const TITLE_BAD = "E2E 直连复盘：异常输出重试";

const REVIEW_RESULT = {
  score: 88,
  summary: "MOCK_SUMMARY_E2E：整体结构清晰、有数据支撑，建议压缩背景铺垫并补足并发细节。",
  strengths: ["MOCK_STRENGTH_1 用 STAR 结构讲清了项目背景", "MOCK_STRENGTH_2 给出了可量化的结果"],
  weaknesses: ["MOCK_WEAKNESS_1 缓存一致性细节停留在结论", "MOCK_WEAKNESS_2 追问时节奏偏慢"],
  suggestions: [
    "MOCK_SUGGESTION_1 准备延迟双删与订阅 binlog 的取舍",
    "MOCK_SUGGESTION_2 用指标口径收束回答",
  ],
  questions: ["MOCK_QUESTION_1 如何衡量留存提升的归因？"],
};

type MockMode = "valid" | "plain-text";

interface CapturedRequest {
  method: string;
  url: string;
  authorization: string;
  contentType: string;
  model: string;
  rawBody: string;
}

interface MockModel {
  baseUrl: string;
  requests: CapturedRequest[];
  mode: MockMode;
  close: () => Promise<void>;
}

let mock: MockModel | null = null;

function model(): MockModel {
  if (!mock) throw new Error("mock model service is not running");
  return mock;
}

function replyPayload(mode: MockMode, modelName: string): string {
  const content =
    mode === "valid"
      ? JSON.stringify(REVIEW_RESULT)
      : "抱歉，这次只输出了一段普通文本，没有按约定的 JSON 结构返回。";
  return JSON.stringify({
    id: "chatcmpl-local-mock",
    object: "chat.completion",
    model: modelName,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
  });
}

/** Controlled OpenAI-compatible endpoint on 127.0.0.1 with permissive CORS. */
async function startMockModel(): Promise<MockModel> {
  const state: MockModel = {
    baseUrl: "",
    requests: [],
    mode: "valid",
    close: async () => undefined,
  };
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const headers: Record<string, string> = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        typeof req.headers["access-control-request-headers"] === "string"
          ? req.headers["access-control-request-headers"]
          : "authorization, content-type",
      "Access-Control-Max-Age": "600",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, headers);
      res.end();
      return;
    }
    req.setEncoding("utf8");
    let rawBody = "";
    req.on("data", (chunk: string) => {
      rawBody += chunk;
    });
    req.on("end", () => {
      let modelName = MOCK_MODEL;
      try {
        const parsed = JSON.parse(rawBody) as { model?: unknown };
        if (typeof parsed.model === "string" && parsed.model) modelName = parsed.model;
      } catch {
        modelName = MOCK_MODEL;
      }
      state.requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        authorization: String(req.headers["authorization"] ?? ""),
        contentType: String(req.headers["content-type"] ?? ""),
        model: modelName,
        rawBody,
      });
      res.writeHead(200, { ...headers, "Content-Type": "application/json; charset=utf-8" });
      res.end(replyPayload(state.mode, modelName));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server did not bind a port");
  state.baseUrl = `http://127.0.0.1:${address.port}/v1`;
  state.close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return state;
}

test.beforeAll(async () => {
  mock = await startMockModel();
});

test.afterAll(async () => {
  const current = mock;
  mock = null;
  if (!current) return;
  // Only the project that really drove the mock writes evidence (skipped projects never call).
  if (current.requests.length > 0) {
    const evidence = {
      generatedAt: new Date().toISOString(),
      endpointBaseUrl: current.baseUrl,
      configuredModel: MOCK_MODEL,
      totalRequests: current.requests.length,
      requests: current.requests.map((item) => ({
        method: item.method,
        url: item.url,
        authorization: item.authorization,
        contentType: item.contentType,
        model: item.model,
        bodyLength: item.rawBody.length,
        bodyContainsMaterial: MATERIAL_TOKENS.filter((token) => item.rawBody.includes(token)),
      })),
    };
    mkdirSync(path.dirname(EVIDENCE_FILE), { recursive: true });
    writeFileSync(EVIDENCE_FILE, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  }
  await current.close();
});

async function snap(page: Page, name: string): Promise<void> {
  if (!SHOT_DIR) return;
  mkdirSync(SHOT_DIR, { recursive: true });
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: false });
}

/** Room header clock (`m:ss`), the only time-looking token in the room modal. */
function parseClock(text: string): number {
  const match = /\b(\d{1,3}):(\d{2})\b/.exec(text);
  if (!match) throw new Error(`no m:ss clock in room text: ${text.slice(0, 200)}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

async function waitForClockAdvance(
  room: Locator,
  from: number,
  timeoutMs = 8_000,
): Promise<number> {
  const started = Date.now();
  for (;;) {
    const value = parseClock(await room.innerText());
    if (value > from) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`room clock stuck at ${from}s`);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

/** Configure the AI model through the real Settings -> AI drawer (no network involved). */
async function configureModel(page: Page, baseUrl: string): Promise<void> {
  await openApp(page, "/settings?tab=ai");
  await page
    .getByRole("button", { name: /保存配置/ })
    .first()
    .click();
  const drawer = page.locator(".ant-drawer").filter({ hasText: "模型配置" });
  await expect(drawer.getByLabel("服务地址")).toBeVisible({ timeout: 15_000 });
  await drawer.getByText("OpenAI 兼容", { exact: true }).click();
  await drawer.getByLabel("服务地址").fill(baseUrl);
  await drawer.getByLabel("模型名称").fill(MOCK_MODEL);
  await drawer.getByLabel("API 密钥").fill(MOCK_KEY);
  const remember = drawer.getByRole("checkbox");
  if (!(await remember.isChecked())) await drawer.locator(".ant-checkbox-wrapper").click();
  await expect(remember).toBeChecked();
  await drawer.getByRole("button", { name: /保存配置/ }).click();
  await expect(drawer).toBeHidden({ timeout: 15_000 });
  await expect(
    page.locator(".ant-message-notice").filter({ hasText: "已保存配置并记住密钥" }).first(),
  ).toBeVisible({ timeout: 15_000 });
}

async function openReviewNew(page: Page, title: string, material: string): Promise<Locator> {
  await page.goto("./interview?tab=review");
  await waitForReady(page);
  await page.getByRole("button", { name: "新建复盘" }).click();
  const reviewModal = page.locator(".ant-modal").filter({ hasText: "新建复盘" });
  await expect(reviewModal).toBeVisible({ timeout: 15_000 });
  await reviewModal.getByTestId("review-title").fill(title);
  await reviewModal.getByTestId("review-material").fill(material);
  await reviewModal.locator(".ant-segmented-item").filter({ hasText: "API 直连" }).click();
  await expect(reviewModal.getByTestId("review-run")).toBeEnabled();
  return reviewModal;
}

function runnerOf(page: Page): Locator {
  return page.locator(".ant-modal").filter({ has: page.getByTestId("ai-runner-run") });
}

test.describe("rework RE-01 / RE-02 / RE-03", () => {
  test("RE-02: a paused room stays paused after reload and the clock does not accumulate", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop chromium only");
    test.setTimeout(180_000);
    await openApp(page, "/interview");
    await page.getByRole("button", { name: "开始模拟面试" }).click();
    await expect(page).toHaveURL(/session=\d+/);
    const room = page.locator(".ant-modal").filter({ hasText: "文字模拟面试" });
    await expect(room).toBeVisible({ timeout: 20_000 });
    const pauseBtn = room.getByRole("button", { name: "暂停", exact: true });
    const resumeBtn = room.getByRole("button", { name: "继续", exact: true });
    await expect(pauseBtn).toBeVisible({ timeout: 20_000 });

    // Pause right after a fresh tick so no tick can slip in while the pause is persisted.
    const beforePause = parseClock(await room.innerText());
    const ticked = await waitForClockAdvance(room, beforePause);
    expect(ticked).toBeGreaterThan(beforePause);
    await pauseBtn.click();
    await expect(resumeBtn).toBeVisible({ timeout: 15_000 });
    await expect(pauseBtn).toHaveCount(0);
    const pausedAt = parseClock(await room.innerText());
    expect(pausedAt).toBe(ticked);
    await expect(room.locator("textarea")).toBeDisabled();

    // Reload: the room must come back paused, frozen on the persisted elapsed time.
    await page.reload();
    await waitForReady(page);
    await expect(room).toBeVisible({ timeout: 20_000 });
    await expect(resumeBtn).toBeVisible({ timeout: 20_000 });
    await expect(pauseBtn).toHaveCount(0);
    await expect(room.locator("textarea")).toBeDisabled();
    const afterReload = parseClock(await room.innerText());
    expect(afterReload).toBe(pausedAt);
    await page.waitForTimeout(2500);
    expect(parseClock(await room.innerText())).toBe(afterReload);
    await snap(page, "re02-paused-reload");

    // Only an explicit resume restarts the clock and restores the pause toggle.
    await resumeBtn.click();
    await expect(pauseBtn).toBeVisible({ timeout: 15_000 });
    await expect(resumeBtn).toHaveCount(0);
    await expect(room.locator("textarea")).toBeEnabled();
    const resumed = await waitForClockAdvance(room, afterReload, 8_000);
    expect(resumed).toBeGreaterThan(afterReload);
  });

  test("RE-03: 3-12 rounds and auto rounds drive the real built-in room progress", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop chromium only");
    test.setTimeout(180_000);
    await openApp(page, "/interview");
    const roundsSelect = page
      .locator(".formgrid label")
      .filter({ hasText: "面试轮数" })
      .locator(".ant-select");
    const sourceSelect = page
      .locator(".formgrid label")
      .filter({ hasText: "题目来源" })
      .locator(".ant-select");
    await expect(roundsSelect).toBeVisible({ timeout: 20_000 });
    await expect(sourceSelect).toHaveText("内置练习题");

    // Fixed choices are exactly 3..12 plus the auto option (built-in bank has 12 questions).
    await roundsSelect.click();
    const dropdown = page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)");
    const option = dropdown.locator(".ant-select-item-option");
    await expect(option.first()).toBeVisible({ timeout: 10_000 });
    const labels = (await option.allInnerTexts()).map((item) => item.trim());
    expect(labels).toEqual([
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
      "自动（8–12 轮）",
    ]);
    await option.filter({ hasText: /^12$/ }).click();
    await expect(roundsSelect).toHaveText("12");
    await expect(sourceSelect).toHaveText("内置练习题");

    await page.getByRole("button", { name: "开始模拟面试" }).click();
    await expect(page).toHaveURL(/session=\d+/);
    const firstUrl = page.url();
    const room = page.locator(".ant-modal").filter({ hasText: "文字模拟面试" });
    await expect(room).toBeVisible({ timeout: 20_000 });
    await expect(room).toContainText("第 1 / 12 题", { timeout: 20_000 });
    await expect(room).not.toContainText("第 1 / 8 题");
    await expect(room).not.toContainText("第 1 / 6 题");

    // Leave the room (auto-pauses and returns to the setup panel), then choose auto rounds.
    await room.locator(".ant-modal-close").click();
    await expect(room).toBeHidden({ timeout: 15_000 });
    await expect(page).not.toHaveURL(/session=/);
    await expect(roundsSelect).toBeVisible({ timeout: 15_000 });
    await roundsSelect.click();
    const autoOption = page
      .locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden)")
      .locator(".ant-select-item-option")
      .filter({ hasText: "自动（8–12 轮）" });
    await expect(autoOption).toBeVisible({ timeout: 10_000 });
    await autoOption.click();
    await expect(roundsSelect).toHaveText("自动（8–12 轮）");
    await expect(sourceSelect).toHaveText("内置练习题");

    // Built-in bank has 12 questions, so auto resolves to min(12, 12) = 12 announced rounds.
    await page.getByRole("button", { name: "开始模拟面试" }).click();
    await expect(page).toHaveURL(/session=\d+/);
    expect(page.url()).not.toBe(firstUrl);
    await expect(room).toBeVisible({ timeout: 20_000 });
    await expect(room).toContainText("第 1 / 12 题", { timeout: 20_000 });
    await expect(room).not.toContainText("第 1 / 8 题");
  });

  test("RE-01: direct review asks for consent, cancels cleanly, then sends once and persists", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop chromium only");
    test.setTimeout(180_000);
    const mockModel = model();
    const baseCount = mockModel.requests.length;
    await configureModel(page, mockModel.baseUrl);
    const reviewModal = await openReviewNew(page, TITLE_OK, MATERIAL_OK);
    const runBtn = reviewModal.getByTestId("review-run");
    await expect(runBtn).toHaveText("AI 辅助分析");
    await runBtn.click();

    const runner = runnerOf(page);
    const receiver = runner.getByTestId("ai-runner-receiver");
    await expect(receiver).toBeVisible({ timeout: 20_000 });
    // Consent view: receiver details + material preview, nothing sent yet.
    await expect(runner).toContainText("发送前确认");
    await expect(runner).toContainText("将发送的资料范围");
    await expect(receiver).toContainText(mockModel.baseUrl);
    await expect(receiver).toContainText(MOCK_MODEL);
    // The API key must never be echoed in the consent view, only the endpoint/model.
    expect(await receiver.innerText()).not.toContain(MOCK_KEY);
    const preview = runner.getByTestId("ai-runner-preview");
    await expect(preview).toHaveValue(new RegExp(MATERIAL_OK.slice(0, 16)));
    await expect(runner.getByTestId("ai-runner-run")).toHaveText("同意并发送");
    await expect(runner.getByTestId("ai-runner-close")).toHaveText("取消");
    expect(mockModel.requests.length).toBe(baseCount);

    // Reject path: cancel keeps the input, sends nothing and saves nothing.
    await runner.getByTestId("ai-runner-close").click();
    await expect(runner).toBeHidden({ timeout: 15_000 });
    await expect(reviewModal.getByTestId("review-material")).toHaveValue(MATERIAL_OK);
    await expect(reviewModal.getByTestId("review-result")).toHaveCount(0);
    await expect(reviewModal.getByTestId("review-save")).toHaveCount(0);
    expect(mockModel.requests.length).toBe(baseCount);

    // Agree: one request with the configured key/model and the user's material.
    await runBtn.click();
    await expect(runner.getByTestId("ai-runner-receiver")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(300);
    expect(mockModel.requests.length).toBe(baseCount);
    await runner.getByTestId("ai-runner-run").click();
    const result = reviewModal.getByTestId("review-result");
    await expect(result).toBeVisible({ timeout: 20_000 });
    await expect(runner).toBeHidden({ timeout: 15_000 });
    expect(mockModel.requests.length).toBe(baseCount + 1);
    const sent = mockModel.requests[baseCount];
    expect(sent.method).toBe("POST");
    expect(sent.url).toBe("/v1/chat/completions");
    expect(sent.authorization).toBe(`Bearer ${MOCK_KEY}`);
    expect(sent.model).toBe(MOCK_MODEL);
    expect(sent.contentType).toContain("application/json");
    expect(sent.rawBody).toContain("MOCK_MATERIAL_E2E");

    // Parsed structure is rendered before saving.
    await expect(result).toContainText(REVIEW_RESULT.summary);
    await expect(result).toContainText(`综合评分 ${REVIEW_RESULT.score}`);
    for (const item of [
      ...REVIEW_RESULT.strengths,
      ...REVIEW_RESULT.weaknesses,
      ...REVIEW_RESULT.suggestions,
    ]) {
      await expect(result).toContainText(item);
    }
    for (const item of REVIEW_RESULT.questions) await expect(result).toContainText(item);

    // Save, reload, and read the stored review back from the database-backed list.
    await reviewModal.getByTestId("review-save").click();
    await expect(
      page.locator(".ant-message-notice").filter({ hasText: "复盘已保存" }).first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(reviewModal).toBeHidden({ timeout: 15_000 });
    const row = page.locator(".padlist .rule").filter({ hasText: TITLE_OK });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await waitForReady(page);
    const reloadedRow = page.locator(".padlist .rule").filter({ hasText: TITLE_OK });
    await expect(reloadedRow).toBeVisible({ timeout: 20_000 });
    await reloadedRow.getByRole("button", { name: "查看结果" }).click();
    const main = page.locator("main#main-content");
    await expect(main).toContainText(REVIEW_RESULT.summary, { timeout: 15_000 });
    await expect(main).toContainText(new RegExp(`表现评分\\s*${REVIEW_RESULT.score}`));
    await expect(main).toContainText(REVIEW_RESULT.strengths[0]);
    await expect(main).toContainText(REVIEW_RESULT.weaknesses[1]);
    await expect(main).toContainText(REVIEW_RESULT.suggestions[1]);
    await expect(main).toContainText(REVIEW_RESULT.questions[0]);
  });

  test("RE-01: a non-JSON model reply keeps the input, saves nothing and succeeds on retry", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium-desktop", "desktop chromium only");
    test.setTimeout(180_000);
    const mockModel = model();
    await configureModel(page, mockModel.baseUrl);
    const reviewModal = await openReviewNew(page, TITLE_BAD, MATERIAL_BAD);
    const runBtn = reviewModal.getByTestId("review-run");
    await runBtn.click();
    const runner = runnerOf(page);
    await expect(runner.getByTestId("ai-runner-receiver")).toBeVisible({ timeout: 20_000 });

    // First reply is plain text: the runner must report the parse failure and keep everything.
    const before = mockModel.requests.length;
    mockModel.mode = "plain-text";
    await runner.getByTestId("ai-runner-run").click();
    const error = runner.getByTestId("ai-runner-error");
    await expect(error).toBeVisible({ timeout: 20_000 });
    await expect(error).toContainText("无法解析为所需结构");
    expect(mockModel.requests.length).toBe(before + 1);
    await expect(reviewModal.getByTestId("review-result")).toHaveCount(0);
    await expect(reviewModal.getByTestId("review-save")).toHaveCount(0);
    await expect(reviewModal.getByTestId("review-material")).toHaveValue(MATERIAL_BAD);
    const retry = runner.getByTestId("ai-runner-run");
    await expect(retry).toBeEnabled();
    await expect(retry).toHaveText("再次发送");
    await snap(page, "re01-bad-format-retry");

    // Second reply is a valid JSON result: retry succeeds and only the good result is saved.
    mockModel.mode = "valid";
    await retry.click();
    const result = reviewModal.getByTestId("review-result");
    await expect(result).toBeVisible({ timeout: 20_000 });
    await expect(result).toContainText(REVIEW_RESULT.summary);
    await expect(runner).toBeHidden({ timeout: 15_000 });
    expect(mockModel.requests.length).toBe(before + 2);
    expect(mockModel.requests[before + 1].rawBody).toContain("MOCK_MATERIAL_BAD");
    await reviewModal.getByTestId("review-save").click();
    await expect(reviewModal).toBeHidden({ timeout: 15_000 });
    await expect(page.locator(".padlist .rule").filter({ hasText: TITLE_BAD })).toBeVisible({
      timeout: 15_000,
    });
    // Exactly one review exists: the failed model output left no record behind.
    await expect(page.locator(".padlist .rule")).toHaveCount(1);
  });
});
