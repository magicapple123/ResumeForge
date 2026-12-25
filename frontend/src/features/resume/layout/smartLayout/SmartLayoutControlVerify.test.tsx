// SPDX-License-Identifier: Apache-2.0
/**
 * 智能排版「真的可用」结构性防线（PM/架构审查回归）：
 * - ⓘ 说明入口真实可点开（HintDetail 不挂在 label 内）；
 * - 主状态条 / 服务端 PDF 页数显示仍 2 页时，结果卡绝不谎报「已铺满 1 页」；
 * - 极限黄条数值取实际应用到草稿的参数，不是 5px/0.9/0mm 地板常量；
 * - 非 AI 场景服务端复核换档绝不误报「AI 没选出结果」；运行中 layout 改变会中止在飞分页请求。
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ResumeDocument } from "../../../../types/resumeDocument";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { ResumeLayout } from "../../../../types";
import { resetWorkbenchLayout, syncWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import {
  CAND_CONFIG_1,
  LAYOUT,
  cand,
  makePreview,
  planOf,
  reflow,
  renderControl,
  runButton,
  seedMeasure,
} from "../../../../test/smartLayoutControlHarness";
import type { RenderedProbe } from "../../../../test/smartLayoutControlHarness";

const apiMocks = vi.hoisted(() => ({
  requestFillPlan: vi.fn(),
  requestFillPlanPick: vi.fn(),
  updateResumeLayout: vi.fn(),
}));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
const paginationMocks = vi.hoisted(() => ({ fetchPaginationReport: vi.fn() }));

vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);
vi.mock("../../pagination/paginationReport", () => paginationMocks);

const DOC = { sections: [] } as unknown as ResumeDocument;
const PAGE = 2600;

function reportWithPages(pagesNeeded: number) {
  return {
    pages: pagesNeeded,
    pagesNeeded,
    pageLimit: 1,
    pageLimitIsUnlimited: false,
    overflow: pagesNeeded > 1,
    lastPageFill: null,
    truncatedAt: null,
    manualBreaks: [],
    warnings: [],
    contentSha256: "",
    renderConfigSha256: "",
  };
}

beforeEach(() => {
  apiMocks.requestFillPlan.mockReset();
  apiMocks.requestFillPlanPick.mockReset();
  apiMocks.updateResumeLayout.mockReset();
  llmMocks.getLLMConfig.mockReset();
  llmMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "", api_key: "" });
  paginationMocks.fetchPaginationReport.mockReset();
  paginationMocks.fetchPaginationReport.mockResolvedValue(reportWithPages(1));
  seedMeasure(2800);
});

afterEach(() => {
  cleanup();
  resetWorkbenchLayout();
});

describe("SmartLayoutControl — 可用性与参数一致性硬防线", () => {
  it("按钮旁挂载可点击的 ⓘ 说明按钮，点开显示 hint 文案", async () => {
    const { ref } = makePreview({}, { used: 2800 });
    renderControl({ previewRef: ref });
    const infoBtn = screen.getByRole("button", {
      name: t("workbench.smartLayout.hintAria"),
    });
    expect(infoBtn.tagName).toBe("BUTTON");
    fireEvent.click(infoBtn);
    expect(await screen.findByText(t("workbench.smartLayout.hint"))).toBeInTheDocument();
  });

  it("实测/状态条仍是 2 页（上限 1 页）时绝不出现「已铺满」，且与主状态条口径一致", async () => {
    const t1 = cand("regular-1-fit", { config: { ...CAND_CONFIG_1, font_scale_adjust: 0.94 } });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1]));
    const rendered: RenderedProbe = { used: 2800 };
    const { ref } = makePreview({ [t1.css]: 2400 }, rendered);

    // 服务端 PDF 复核：预检可能没看到，但写回后对实际 merged 配置的真实分页报告说还需 2 页。
    paginationMocks.fetchPaginationReport.mockResolvedValue(reportWithPages(2));

    const { onChangeSpy } = renderControl({
      previewRef: ref,
      document: DOC,
      onChangeSpy: () => {
        reflow(rendered, 2400);
        // 画布主状态条来源的 layoutStatus 也明确报告 2 页 / overflow（复刻 PM 截图状态）。
        syncWorkbenchLayout({
          measure: { usedHeight: 2400, pageContentHeight: PAGE, pageLimit: 1 },
          layoutStatus: { pages: 1, overflow: true, pagesNeeded: 2, pagesRendered: 2 },
        });
      },
    });

    fireEvent.click(runButton());

    const alertTitle = await screen.findByText(
      t("workbench.smartLayout.appliedStillOver", { pages: 2, limit: 1 }),
    );
    expect(alertTitle).toBeInTheDocument();
    expect(screen.queryByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 }))).toBeNull();
    // 溢出 Alert 不挂 role=status（只有「已铺满/已尽量铺满」成功结果行才挂 role=status）。
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText(t("workbench.smartLayout.appliedButOver"))).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("workbench.smartLayout.undo") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("workbench.smartLayout.retry") }),
    ).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    // 确认写回后的自检不是走空 CSS，而是选中候选的非空 CSS 探针 + 未缓存分页复核。
    expect(apiMocks.updateResumeLayout).not.toHaveBeenCalled();
  });

  it("极限黄条展示实际应用的 layout 参数换算值，而非 5px/0.9/0mm 理论地板", async () => {
    const stdLayout: ResumeLayout = {
      ...LAYOUT,
      font_scale: "standard",
      format_config: { ...LAYOUT.format_config },
    };
    // 14px 标准字号 × 0.8 = 11.2px；line_height 1.3、page_padding 8、section_gap 0.9。
    const x1 = cand("extreme-mid", {
      tier: "extreme",
      config: {
        ...CAND_CONFIG_1,
        font_scale_adjust: 0.8,
        line_height: 1.3,
        page_padding: 8,
        section_gap: 0.9,
      },
    });
    const x2 = cand("extreme-floor", {
      tier: "extreme",
      config: { ...CAND_CONFIG_1, font_scale_adjust: 0.357, line_height: 0.9, page_padding: 0 },
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([x1, x2], { extreme_available: true }));
    const rendered: RenderedProbe = { used: 3100 };
    seedMeasure(3100);
    const { ref } = makePreview({ [x1.css]: 2450, [x2.css]: 2300 }, rendered);
    const onUndo = vi.fn();
    renderControl({
      previewRef: ref,
      initialLayout: stdLayout,
      onUndo,
      onChangeSpy: () => reflow(rendered, 2450),
    });

    fireEvent.click(runButton());
    await screen.findByRole("alertdialog");
    fireEvent.click(
      screen.getByRole("button", { name: t("workbench.smartLayout.extremeConfirmOk") }),
    );

    // 请求了 extreme:true，且真正应用的是极限候选；黄条数值是实际应用的 11.2px/1.3/8mm。
    expect(
      await screen.findByText(
        t("workbench.smartLayout.extremeApplied", {
          fontPx: 11.2,
          lineHeight: 1.3,
          padding: 8,
        }),
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        t("workbench.smartLayout.extremeApplied", { fontPx: 5, lineHeight: 0.9, padding: 0 }),
      ),
    ).toBeNull();

    // 常驻黄条上的「撤销」可点击触发 onUndo。
    const undoButtons = screen.getAllByRole("button", { name: t("workbench.smartLayout.undo") });
    fireEvent.click(undoButtons[undoButtons.length - 1]);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("非 AI 场景服务端复核把首选换成次优常规档时，不显示「AI 没选出结果」", async () => {
    const t1 = cand("regular-first", { config: { ...CAND_CONFIG_1, section_gap: 1.3 } });
    const t2 = cand("regular-second", { config: { ...CAND_CONFIG_1, section_gap: 1.2 } });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2]));
    const rendered: RenderedProbe = { used: 2800 };
    const { ref } = makePreview({ [t1.css]: 2300, [t2.css]: 2350 }, rendered);

    paginationMocks.fetchPaginationReport.mockImplementation(
      async (_id: number, body: { format_config?: { section_gap?: number } }) =>
        reportWithPages(body.format_config?.section_gap === 1.3 ? 2 : 1),
    );

    const { onChangeSpy } = renderControl({
      previewRef: ref,
      document: DOC,
      onChangeSpy: () => reflow(rendered, 2350),
    });

    fireEvent.click(runButton());

    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledTimes(1));
    const applied = onChangeSpy.mock.calls[0][0] as ResumeLayout;
    expect(applied.format_config?.section_gap).toBe(1.2);
    await waitFor(() => expect(screen.getByRole("status")).toBeInTheDocument());
    expect(screen.queryByText(t("workbench.smartLayout.aiFallback"))).toBeNull();
  });

  it("运行中草稿 layout 变化会中止在飞的服务端分页复核（AbortSignal 被 abort）", async () => {
    const t1 = cand("regular-first", { config: { ...CAND_CONFIG_1, section_gap: 1.3 } });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1]));
    const rendered: RenderedProbe = { used: 2800 };
    const { ref } = makePreview({ [t1.css]: 2300 }, rendered);

    const signals: (AbortSignal | undefined)[] = [];
    paginationMocks.fetchPaginationReport.mockImplementation(
      (_id: number, _body: unknown, signal?: AbortSignal) => {
        signals.push(signal);
        return new Promise(() => {});
      },
    );

    const { view, onChangeSpy } = renderControl({
      previewRef: ref,
      document: DOC,
    });

    fireEvent.click(runButton());
    await waitFor(() => expect(signals.length).toBeGreaterThanOrEqual(1));
    expect(signals[0]?.aborted).toBe(false);

    // 模拟用户在复核未回时改草稿参数 → 旧 run 失效并中止在飞请求。
    seedMeasure(2900);
    await waitFor(() => expect(signals[0]?.aborted).toBe(true));
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(view.container.querySelector("[data-smart-layout-confirm]")).toBeNull();
  });
});
