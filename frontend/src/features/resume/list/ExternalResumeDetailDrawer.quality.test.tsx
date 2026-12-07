// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历详情弹层的「质量检测」页签（Q3）：文本检查 / 风险扫描 / ATS 检测三合一。
 *
 * 从 `ExternalResumeDetailDrawer.test.tsx` 拆出来：那份文件已经贴着 500 行硬闸门，
 * 而质量检测自带三套状态、还要验外部 id 的任务载荷，跟"原件怎么渲染"不是一回事。
 * 原件 / 文本 / 编辑 / 历史版本的断言仍在原文件里，两边都不删。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import ExternalResumeDetailDrawer from "./ExternalResumeDetailDrawer";

const apiMocks = vi.hoisted(() => ({
  getExternalResume: vi.fn(),
  getExternalResumeAnalysis: vi.fn(),
  checkExternalResumeAts: vi.fn(),
  getExternalResumeBlocks: vi.fn(),
  measureExternalResumeBlock: vi.fn(),
  editExternalResumeBlock: vi.fn(),
  listExternalResumeRevisions: vi.fn(),
  restoreExternalResumeRevision: vi.fn(),
  getExternalResumeRevisionText: vi.fn(),
  externalResumeFileUrl: (id: number, revisionId?: number) =>
    revisionId == null
      ? `/api/external-resumes/${id}/file`
      : `/api/external-resumes/${id}/file?revision_id=${revisionId}`,
}));
vi.mock("../../../api/externalResumes", () => apiMocks);

/**
 * 风险扫描走统一任务地基：这里只验"载荷里带的是外部 id、界面按 scope 分支"这一层，
 * 轮询与通知由 `utils/backgroundTasks*.test.ts` 负责（替身见 `test/aiTaskEntryBridge`）。
 */
const riskRuns = vi.hoisted(() => ({ payloads: [] as Record<string, unknown>[] }));
vi.mock("../../../utils/aiTaskEntry", async () => {
  const { createAiTaskEntryBridge } = await import("../../../test/aiTaskEntryBridge");
  return createAiTaskEntryBridge({
    run: async (payload) => {
      riskRuns.payloads.push(payload);
      if (payload.external_resume_id != null) {
        return {
          external_resume_id: payload.external_resume_id,
          risk_scan: {
            resume_id: 0,
            points: [],
            summary: { deep_dive: 0, compliance: 0, duplicate: 0, exaggeration: 0, sensitive: 0 },
            remote_enhancement_available: false,
            llm_used: false,
            notes: [],
          },
        };
      }
      return { resume_id: payload.resume_id, risk_scan: null };
    },
  });
});

// 弹层模块会连带加载原件预览（pdf.js）：jsdom 里没有 canvas/worker，只要求它别炸。
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 600 * scale,
          height: 800 * scale,
        }),
        render: () => ({ promise: Promise.resolve() }),
        cleanup: () => undefined,
      }),
    }),
    destroy: () => Promise.resolve(),
  }),
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "pdf-worker-url" }));

const RECORD = {
  id: 7,
  file_id: 21,
  name: "外部简历.pdf",
  mime: "application/pdf",
  text_chars: 12,
  has_text: true,
  job_id: null,
  job_title: "",
  created_at: "2026-11-10T10:00:00",
  updated_at: "2026-11-10T10:00:00",
  warnings: [],
  text: "Zhang San Backend Engineer",
};

const ANALYSIS = {
  resume_id: 7,
  text_chars: 12,
  line_count: 1,
  estimated_pages: 0.1,
  has_text: true,
  warnings: [],
  checks: [
    {
      key: "placeholder",
      count: 1,
      ratio: null,
      sample_size: 1,
      items: [{ line: 1, text: "TO-DO project" }],
      keywords: null,
    },
    { key: "contact", count: 0, ratio: null, sample_size: 1, items: [], keywords: null },
    { key: "length", count: 12, ratio: null, sample_size: 1, items: [], keywords: null },
  ],
};

function renderDrawer() {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <AntdApp>
        <ExternalResumeDetailDrawer resumeId={7} initialTab="check" onClose={onClose} />
      </AntdApp>
    </MemoryRouter>,
  );
  return { onClose };
}

beforeEach(() => {
  apiMocks.getExternalResume.mockReset().mockResolvedValue(RECORD);
  apiMocks.getExternalResumeAnalysis.mockReset().mockResolvedValue(ANALYSIS);
  apiMocks.checkExternalResumeAts.mockReset();
  apiMocks.getExternalResumeBlocks.mockReset();
  apiMocks.measureExternalResumeBlock.mockReset();
  apiMocks.editExternalResumeBlock.mockReset();
  apiMocks.listExternalResumeRevisions.mockReset().mockResolvedValue({
    resume_id: 7,
    total: 0,
    items: [],
  });
  apiMocks.restoreExternalResumeRevision.mockReset();
  apiMocks.getExternalResumeRevisionText.mockReset();
  riskRuns.payloads.length = 0;
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ExternalResumeDetailDrawer · 质量检测（Q3）", () => {
  it("三个子页签，文本检查条目化结论带行号", async () => {
    renderDrawer();

    const tabs = await screen.findByTestId("external-quality-tabs");
    expect(
      within(tabs).getByRole("tab", { name: t("externalEdit.quality.tabText") }),
    ).toBeInTheDocument();
    expect(
      within(tabs).getByRole("tab", { name: t("externalEdit.quality.tabRisk") }),
    ).toBeInTheDocument();
    expect(
      within(tabs).getByRole("tab", { name: t("externalEdit.quality.tabAts") }),
    ).toBeInTheDocument();

    expect(await screen.findByText(t("resumesPage.external.checkHint"))).toBeInTheDocument();
    expect(screen.getByText(t("resumesPage.external.checkPlaceholder"))).toBeInTheDocument();
    expect(
      screen.getByText(t("resumesPage.external.checkPlaceholderDetail", { count: 1 })),
    ).toBeInTheDocument();
    expect(screen.getByText(t("resumesPage.external.checkContactMissing"))).toBeInTheDocument();
    expect(screen.getByText(/TO-DO/)).toBeInTheDocument();
  });

  it("ATS 子页签：走外部简历的检测接口，只展示 format/keyword，无 JD 时总分为「—」", async () => {
    apiMocks.checkExternalResumeAts.mockResolvedValue({
      resume_id: 7,
      issues: [
        {
          category: "format",
          severity: "medium",
          title: "有特殊符号",
          detail: "正文里有装饰性字符",
          evidence: ["★"],
          suggestion: "去掉装饰性符号",
        },
      ],
      matched_keywords: [],
      missing_keywords: [],
      score: null,
      disclaimer: "本地规则估计，不代表真实 ATS 解析结果",
      summary: { format: 1, keyword: 0 },
      subscores: { format: 50, keyword: 50 },
      coverage_ratio: null,
    });
    renderDrawer();

    fireEvent.click(await screen.findByRole("tab", { name: t("externalEdit.quality.tabAts") }));

    expect(await screen.findByTestId("external-quality-ats")).toBeInTheDocument();
    expect(screen.getByText(t("externalEdit.quality.atsNotice"))).toBeInTheDocument();
    // 外部简历只有一段纯文本：位置分项既不该被请求，也不该被展示。
    expect(screen.queryByText(t("atsCheck.category.position.label"))).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: t("atsCheck.action.run") }));

    await waitFor(() => expect(apiMocks.checkExternalResumeAts).toHaveBeenCalledWith(7, ""));
    // 无 JD = 没有参考分：显示「—」，不能拿 0 分冒充"未检测"。
    expect(await screen.findByText("—")).toBeInTheDocument();
    expect(screen.queryByText(t("atsCheck.category.position.label"))).toBeNull();
  });

  it("风险子页签：走外部风险任务（载荷只有 external_resume_id），且不给「沉淀为经验」", async () => {
    renderDrawer();

    fireEvent.click(await screen.findByRole("tab", { name: t("externalEdit.quality.tabRisk") }));
    const start = await screen.findByRole("button", { name: t("riskPanel.action.start") });
    // 挂载不发请求：风险扫描可能调模型，必须由用户点。
    expect(riskRuns.payloads).toHaveLength(0);

    fireEvent.click(start);

    await waitFor(() => expect(riskRuns.payloads).toHaveLength(1));
    // 外部简历是独立 id 空间：载荷只能带 external_resume_id。
    expect(riskRuns.payloads[0]).toMatchObject({ external_resume_id: 7 });
    expect(riskRuns.payloads[0]).not.toHaveProperty("resume_id");

    expect(await screen.findByText(t("riskPanel.summary", { count: 0 }))).toBeInTheDocument();
    // 外部简历不在事实台账里，「沉淀为经验」对它不成立。
    expect(screen.queryByText(t("knowledgePage.capture.experience"))).toBeNull();
  });

  it("没有提取到文字：只说明无法检查，不发检查请求、也不出现「正常」", async () => {
    apiMocks.getExternalResume.mockResolvedValue({
      ...RECORD,
      name: "scan-file.pdf",
      has_text: false,
      text: "",
      text_chars: 0,
    });
    renderDrawer();

    expect(await screen.findByText(t("resumesPage.external.textEmpty"))).toBeInTheDocument();
    expect(screen.getByText(t("resumesPage.external.checkNoText"))).toBeInTheDocument();
    expect(screen.queryByText(t("resumesPage.external.checkStatusOk"))).toBeNull();
    expect(apiMocks.getExternalResumeAnalysis).not.toHaveBeenCalled();
  });
});
