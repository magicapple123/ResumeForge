// SPDX-License-Identifier: Apache-2.0
/** RE-01: new interview review modal runs real direct AI / manual Prompt collaboration. */
import { App as AntdApp } from "antd";
import { createElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import { createAiService } from "../../../core/ai/service";
import type { AiConfig, AiService } from "../../../core/ai/types";
import type { BrowserPlatform } from "../../../platform/contracts";
import { BrowserPlatformProvider } from "../../../platform/context";
import { closeConnection, openWorkspace, type Workspace } from "../../../test/env";
import { MemoryPrefs, MemorySecrets } from "../../../core/ai/__tests__/testSupport";
import V3Standalone from "../../shell/V3Standalone";
import { addMessage, createSession, listSessions } from "./liteSessionRepo";
import { listLiteJobs, listLiteResumes } from "./liteBankRepo";
import { listReviews } from "./liteReviewRepo";
import LiteReviewNewModal from "./LiteReviewNewModal";
import { listTaskLogs, clearTaskLogs } from "../ai/liteAiTaskLog";

const REVIEW_JSON = {
  score: 86,
  summary: "整体表达清晰，项目细节还需要更具体的证据。",
  strengths: ["结构清晰", "能主动承认不足"],
  weaknesses: ["项目指标缺少数据", "回答偏长"],
  suggestions: ["用 STAR 重写项目经历", "准备 2 个量化结果"],
  questions: ["当时为什么选择这个方案？", "如果重来一次你会怎么改进？"],
};
const CONFIG: AiConfig = {
  provider: "deepseek",
  baseUrl: "https://api.example.com/v1",
  model: "test-model",
  protocol: "openai",
  temperature: 0.2,
  maxTokens: 2048,
};
function openAiText(text: string): Response {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({ choices: [{ message: { role: "assistant", content: text } }] }),
  } as unknown as Response;
}

function jsonResponse(status: number, payload: unknown): Response {
  return {
    ok: false,
    status,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

interface Harness {
  workspace: Workspace;
  prefs: MemoryPrefs;
  service: AiService;
  fetchImpl: ReturnType<typeof vi.fn>;
  platform: BrowserPlatform;
  onSaved: () => void;
  onClose: () => void;
}

async function seedJob(workspace: Workspace, title: string, company: string): Promise<number> {
  return workspace.db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO job (title, company, location, salary, job_type, description, requirements, additional_info, keywords, source, source_url, posted_at, status, note, favorite, created_at, updated_at) VALUES (?, ?, '', '', '', ?, ?, '', '[]', '', '', '', '', '', 0, '2026-12-30 09:00:00', '2026-12-30 09:00:00')",
      [title, company, "负责核心业务设计与迭代", "三年以上经验"],
    );
    return Number(result.lastInsertRowid);
  });
}

async function seedResume(workspace: Workspace, title: string, text: string): Promise<number> {
  const content = {
    version: 2,
    language: "zh-CN",
    header: { items: [], contact_breaks: [] },
    sections: [
      {
        key: "summary",
        title: "Summary",
        kind: "text",
        layout: {},
        entries: [
          {
            id: "entry_1",
            hidden: false,
            lock_content: false,
            lock_layout: false,
            layout: {},
            items: [{ kind: "text", id: "tx_1", style: "paragraph", text, hidden: false }],
          },
        ],
      },
    ],
  };
  return workspace.db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO resume_record (title, job_id, job_title, company, content, warnings, source, favorite, favorited_at, favorited_at_estimated, draft, revision, document_mode, document_version, model, tone, enhancement_enabled, enhancement_level, template, format_name, format_config, page_limit, font_scale, language, custom_instruction, note, parse_error, coverage_notes, fact_annotations, rationale, created_at, updated_at, deleted_at, parent_revision_id, context_snapshot) VALUES (?, ?, ?, ?, ?, '[]', 'manual', 0, NULL, 0, 0, 0, 'resume', 2, 'manual', 'standard', 0, 'balanced', 'classic', '', '{}', 1, 'standard', ?, ?, '', '', '[]', '[]', '', ?, ?, NULL, NULL, NULL)",
      [
        title,
        null,
        "",
        "",
        JSON.stringify(content),
        "zh-CN",
        "",
        "2026-12-30 09:00:00",
        "2026-12-30 09:00:00",
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

function renderModal(
  harness: Harness,
  props: Partial<Parameters<typeof LiteReviewNewModal>[0]> = {},
): ReturnType<typeof render> {
  return render(
    createElement(
      AntdApp,
      null,
      createElement(BrowserPlatformProvider, {
        platform: harness.platform,
        children: createElement(
          MemoryRouter,
          null,
          createElement(V3Standalone, {
            children: createElement(LiteReviewNewModal, {
              open: true,
              sessions: [],
              jobs: [],
              resumes: [],
              initialSessionId: null,
              onClose: harness.onClose,
              onSaved: harness.onSaved,
              ...props,
            }),
          }),
        ),
      }),
    ),
  );
}

const workspaces: Workspace[] = [];

async function freshHarness(): Promise<Harness> {
  const workspace = await openWorkspace();
  workspaces.push(workspace);
  const prefs = new MemoryPrefs();
  const secrets = new MemorySecrets();
  const fetchImpl = vi.fn();
  const service = createAiService({
    store: secrets.asStore(),
    prefs,
    db: workspace.db,
    now: () => new Date("2026-12-30T10:00:00.000Z"),
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const platform = { db: workspace.db, ai: service } as unknown as BrowserPlatform;
  return {
    workspace,
    prefs,
    service,
    fetchImpl,
    platform,
    onSaved: vi.fn<() => void>(),
    onClose: vi.fn<() => void>(),
  };
}

async function configureDirect(harness: Harness): Promise<void> {
  await harness.service.saveConfig(CONFIG);
  await harness.service.rememberKey("sk-test-secret");
}

afterAll(() => {
  for (const workspace of workspaces) closeConnection(workspace);
});
beforeEach(() => {
  clearTaskLogs();
});
describe("LiteReviewNewModal direct API flow", () => {
  it("loads session defaults, asks for consent with receiver and preview, parses, and saves review + history", async () => {
    localStorage.setItem("rf.lite.ai.mode", "direct");
    const harness = await freshHarness();
    await configureDirect(harness);
    const jobId = await seedJob(harness.workspace, "高级产品经理", "星河科技");
    const resumeId = await seedResume(
      harness.workspace,
      "产品经理简历",
      "五年产品经验，负责增长项目",
    );
    const sessionId = await createSession(harness.workspace.db, {
      title: "星河科技一面",
      job_id: jobId,
      job_title: "高级产品经理",
      company: "星河科技",
      resume_id: resumeId,
      resume_title: "产品经理简历",
      job_material_name: "",
      job_material_text: "负责核心业务设计与迭代",
      resume_material_name: "",
      resume_material_text: "五年产品经验，负责增长项目",
      duration_seconds: 600,
      interview_type: "comprehensive",
      difficulty: "medium",
      interviewer_style: "strict",
      rounds: 2,
      persona: "",
      focus: "",
    });
    await addMessage(harness.workspace.db, sessionId, {
      role: "assistant",
      content: "请介绍一个你最有成就感的项目",
      context: { kind: "question" },
    });
    await addMessage(harness.workspace.db, sessionId, {
      role: "user",
      content: "我负责了增长项目，把转化率从 10% 提升到 15%",
    });
    harness.fetchImpl.mockResolvedValueOnce(openAiText(JSON.stringify(REVIEW_JSON)));
    const sessions = await listSessions(harness.workspace.db);
    renderModal(harness, {
      sessions,
      jobs: await listLiteJobs(harness.workspace.db),
      resumes: await listLiteResumes(harness.workspace.db),
      initialSessionId: sessionId,
    });
    // Session defaults: transcript and job/resume scope appear once messages load.
    await waitFor(() =>
      expect(screen.getByTestId("review-scope-session").textContent).toContain("2"),
    );
    expect(screen.getByTestId("review-scope-job").textContent).toContain("高级产品经理");
    expect(screen.getByTestId("review-scope-resume").textContent).toContain("产品经理简历");
    const questions = screen.getByTestId("review-questions") as HTMLTextAreaElement;
    expect(questions.value).toContain("请介绍一个你最有成就感的项目");
    // Clearing the auto-filled questions leaves no manual note yet: the text scope is absent.
    fireEvent.change(questions, { target: { value: "" } });
    expect(screen.getByTestId("review-scope-text").textContent).toContain(V3.lite_ai_none);

    fireEvent.change(screen.getByTestId("review-material"), {
      target: { value: "面试时项目指标答得不够具体" },
    });
    expect(screen.getByTestId("review-scope-text").textContent).not.toContain(V3.lite_ai_none);
    fireEvent.click(screen.getByTestId("review-run"));

    // Consent gate: receiver + material preview are shown, nothing sent yet.
    const preview = (await screen.findByTestId("ai-runner-preview")) as HTMLTextAreaElement;
    expect(preview.value).toContain("请介绍一个你最有成就感的项目");
    expect(preview.value).toContain("面试时项目指标答得不够具体");
    expect(preview.value).toContain("五年产品经验");
    expect(screen.getByTestId("ai-runner-receiver").textContent).toContain(CONFIG.baseUrl);
    expect(harness.fetchImpl).not.toHaveBeenCalled();
    expect(await harness.service.listHistory()).toHaveLength(0);

    fireEvent.click(screen.getByTestId("ai-runner-run"));
    await waitFor(() => expect(harness.fetchImpl).toHaveBeenCalledTimes(1));

    // Structured result panel uses the interview_review parse shape.
    const result = await screen.findByTestId("review-result");
    expect(result.textContent).toContain("86");
    expect(result.textContent).toContain(REVIEW_JSON.summary);
    expect(result.textContent).toContain(REVIEW_JSON.strengths[0]);
    expect(result.textContent).toContain(REVIEW_JSON.weaknesses[0]);
    expect(result.textContent).toContain(REVIEW_JSON.suggestions[0]);
    expect(result.textContent).toContain(REVIEW_JSON.questions[0]);
    expect(harness.fetchImpl).toHaveBeenCalledTimes(1);

    // History is already stored by the shared runner and replayable without a new request.
    const history = await harness.service.listHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      workflow: "interview_review",
      mode: "direct",
      model: CONFIG.model,
      result: expect.objectContaining({ score: 86, summary: REVIEW_JSON.summary }),
    });
    expect(history[0].rawText).toContain(REVIEW_JSON.summary);

    // Save only happens after explicit confirmation.
    expect(await listReviews(harness.workspace.db)).toHaveLength(0);
    fireEvent.click(screen.getByTestId("review-save"));
    await waitFor(() => expect(harness.onSaved).toHaveBeenCalled());
    const reviews = await listReviews(harness.workspace.db);
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({
      job_id: jobId,
      job_title: "高级产品经理",
      company: "星河科技",
      resume_id: resumeId,
      resume_title: "产品经理简历",
      model: CONFIG.model,
      title: "星河科技一面",
    });
    expect(reviews[0].analysis).toMatchObject({
      score: 86,
      summary: REVIEW_JSON.summary,
      strengths: REVIEW_JSON.strengths.join("\n"),
      gaps: REVIEW_JSON.weaknesses.join("\n"),
      intent: REVIEW_JSON.questions.join("\n"),
    });
    expect(reviews[0].suggestions).toEqual(REVIEW_JSON.suggestions);
    expect(harness.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("keeps manual Prompt copy/paste collaboration without any network request", async () => {
    const harness = await freshHarness();
    renderModal(harness);
    const runButton = screen.getByTestId("review-run") as HTMLButtonElement;
    expect(runButton.disabled).toBe(true);
    fireEvent.change(screen.getByTestId("review-material"), {
      target: { value: "复盘：自我介绍太长，项目问题没有量化结果" },
    });
    expect((screen.getByTestId("review-run") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("review-run"));

    const raw = (await screen.findByTestId("ai-runner-raw")) as HTMLTextAreaElement;
    const promptArea = screen.getByTestId("ai-runner-preview") as HTMLTextAreaElement;
    expect(promptArea.value).toContain("复盘：自我介绍太长");

    // Structure error: raw text stays so the user can fix and retry.
    fireEvent.change(raw, { target: { value: "not json" } });
    fireEvent.click(screen.getByTestId("ai-runner-parse"));
    expect((await screen.findByTestId("ai-runner-error")).textContent).toContain(
      V3.lite_ai_parse_failed,
    );
    expect(raw.value).toBe("not json");

    fireEvent.change(raw, { target: { value: JSON.stringify(REVIEW_JSON) } });
    fireEvent.click(screen.getByTestId("ai-runner-parse"));
    const result = await screen.findByTestId("review-result");
    expect(result.textContent).toContain(REVIEW_JSON.summary);
    expect(harness.fetchImpl).not.toHaveBeenCalled();

    const history = await harness.service.listHistory();
    expect(history).toHaveLength(1);
    expect(history[0].mode).toBe("manual");

    fireEvent.click(screen.getByTestId("review-save"));
    await waitFor(() => expect(harness.onSaved).toHaveBeenCalled());
    const reviews = await listReviews(harness.workspace.db);
    expect(reviews).toHaveLength(1);
    expect(reviews[0].model).toBe("manual");
    expect(reviews[0].title).toBe(V3.lite_rev_standalone);
    expect(harness.fetchImpl).not.toHaveBeenCalled();
  });

  it("sends nothing when the consent prompt is declined, and keeps the draft for the next try", async () => {
    localStorage.setItem("rf.lite.ai.mode", "direct");
    const harness = await freshHarness();
    await configureDirect(harness);
    renderModal(harness);
    const material = screen.getByTestId("review-material") as HTMLTextAreaElement;
    fireEvent.change(material, { target: { value: "拒绝授权时不应发送" } });
    fireEvent.click(screen.getByTestId("review-run"));
    await screen.findByTestId("ai-runner-preview");
    fireEvent.click(screen.getByTestId("ai-runner-close"));
    await waitFor(() => expect(screen.queryByTestId("ai-runner-preview")).toBeNull());
    expect(harness.fetchImpl).not.toHaveBeenCalled();
    expect(harness.onSaved).not.toHaveBeenCalled();
    expect(material.value).toBe("拒绝授权时不应发送");
    const consent = await harness.service.getConsentState("interview_review", {
      materialText: "拒绝授权时不应发送",
    });
    expect(consent.granted).toBe(false);
    expect(await harness.service.listHistory()).toHaveLength(0);
  });

  it("reports 401 without losing input, supports cancel, and retries the same request", async () => {
    localStorage.setItem("rf.lite.ai.mode", "direct");
    const harness = await freshHarness();
    await configureDirect(harness);
    harness.fetchImpl
      .mockResolvedValueOnce(jsonResponse(401, { error: { message: "invalid key" } }))
      .mockImplementationOnce((_input: unknown, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          const fail = () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          };
          if (init?.signal?.aborted) fail();
          else init?.signal?.addEventListener("abort", fail, { once: true });
        });
      })
      .mockResolvedValueOnce(openAiText(JSON.stringify(REVIEW_JSON)));
    renderModal(harness);
    const material = screen.getByTestId("review-material") as HTMLTextAreaElement;
    fireEvent.change(material, { target: { value: "需要保留的复盘输入" } });
    fireEvent.click(screen.getByTestId("review-run"));
    await screen.findByTestId("ai-runner-preview");
    fireEvent.click(screen.getByTestId("ai-runner-run"));
    const errorBox = await screen.findByTestId("ai-runner-error");
    expect(errorBox.textContent).not.toBe("");
    expect(harness.fetchImpl).toHaveBeenCalledTimes(1);
    expect(await harness.service.listHistory()).toHaveLength(0);
    expect(material.value).toBe("需要保留的复盘输入");

    // Retry then cancel while hanging: no result, no history, input still kept.
    fireEvent.click(screen.getByTestId("ai-runner-run"));
    const cancel = await screen.findByTestId("ai-runner-cancel");
    fireEvent.click(cancel);
    await waitFor(() => expect(harness.fetchImpl).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(listTaskLogs().some((log) => log.status === "canceled")).toBe(true));
    expect(
      listTaskLogs().every((log) => log.status !== "failed" || log.errorCode !== "ai.cancelled"),
    ).toBe(true);
    expect(await harness.service.listHistory()).toHaveLength(0);
    expect(material.value).toBe("需要保留的复盘输入");
    expect(screen.queryByTestId("review-result")).toBeNull();

    // Third attempt succeeds on the same retained input.
    fireEvent.click(screen.getByTestId("ai-runner-run"));
    await screen.findByTestId("review-result");
    expect(harness.fetchImpl).toHaveBeenCalledTimes(3);
    expect((await harness.service.listHistory()).length).toBe(1);
  });
});

describe("liteReviewRepo review draft helpers", () => {
  it("builds one material text from transcript, questions and notes only when present", async () => {
    const { buildReviewAiInput } = await import("./liteReviewRepo");
    const input = buildReviewAiInput({
      job: { id: 1, title: "产品经理", company: "星河科技", description: "JD" },
      resume: { id: 2, title: "简历", text: "RESUME" },
      transcript: "I1: 问题\n\nC1: 回答",
      material: "自己的复盘",
      questions: ["问题一", " ", "问题二"],
    });
    expect(input.job?.title).toBe("产品经理");
    expect(input.resume?.text).toBe("RESUME");
    expect(input.materialText).toContain("I1: 问题");
    expect(input.materialText).toContain("1. 问题一");
    expect(input.materialText).toContain("2. 问题二");
    expect(input.materialText).toContain("自己的复盘");
    const empty = buildReviewAiInput({ transcript: "  ", material: "", questions: [] });
    expect(empty.materialText).toBe("");
    expect(empty.job).toBeUndefined();
  });

  it("reports which scopes are actually present", async () => {
    const { buildReviewAiInput, reviewScopeSummary } = await import("./liteReviewRepo");
    const input = buildReviewAiInput({
      job: { title: "产品经理", company: "星河" },
      transcript: "",
      material: "笔记",
      questions: [],
    });
    const scopes = reviewScopeSummary(input, {
      transcript: "",
      material: "笔记",
      questions: [],
    });
    expect(scopes.map((item) => [item.key, item.present])).toEqual([
      ["job", true],
      ["resume", false],
      ["session", false],
      ["text", true],
    ]);
  });

  it("maps interview_review parse output to review record fields", async () => {
    const { reviewRecordFromResult } = await import("./liteReviewRepo");
    const payload = reviewRecordFromResult(REVIEW_JSON, {
      title: "星河科技一面",
      jobId: 1,
      jobTitle: "产品经理",
      company: "星河科技",
      resumeId: 2,
      resumeTitle: "简历",
      sessionId: 3,
      material: "手写复盘",
      questions: ["问题一"],
      model: "test-model",
    });
    expect(payload).toMatchObject({
      job_id: 1,
      resume_id: 2,
      questions: REVIEW_JSON.questions,
      suggestions: REVIEW_JSON.suggestions,
      model: "test-model",
    });
    expect(payload.analysis).toMatchObject({
      title: "星河科技一面",
      material: "手写复盘",
      notes: "手写复盘",
      score: 86,
      summary: REVIEW_JSON.summary,
      session_id: 3,
      updated_by: "lite",
    });
  });
});
