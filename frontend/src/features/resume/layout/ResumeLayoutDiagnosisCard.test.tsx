// SPDX-License-Identifier: Apache-2.0
/**
 * 版面诊断面板：结论展示、优化器入口与「加一页」。
 *
 * 旧「自动一页」按钮已收编到制作台的「智能排版」（features/resume/layout/smartLayout）：
 * 这里只剩反证——溢出且带收紧阶梯时诊断卡里也不再出现那颗旧按钮，避免两个入口并存。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { t } from "../../../i18n";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResumeLayoutAnalysis } from "../../../types";
import type { ResumePreviewHandle } from "../preview/ResumePreview";
import ResumeLayoutDiagnosisCard from "./ResumeLayoutDiagnosisCard";

const apiMocks = vi.hoisted(() => ({
  analyzeResumeLayout: vi.fn(),
  updateResumeLayout: vi.fn(),
}));

vi.mock("../../../api/resumes", () => apiMocks);

const LAYOUT = {
  template: "elegant",
  format_name: "compact",
  page_limit: 1,
  font_scale: "large" as const,
};

const MEASURE = { usedHeight: 2800, pageContentHeight: 2600, pageLimit: 1 };

function analysis(overrides: Partial<ResumeLayoutAnalysis> = {}): ResumeLayoutAnalysis {
  return {
    diagnosis: {
      status: "overflow",
      status_label: "超出所选页数",
      summary: "内容按当前版式需要 2 页，超过所选的 1 页。",
      fill: 1.08,
      pages_needed: 2,
      page_limit: 1,
      pages: [],
      suggestions: [
        { kind: "restructure", title: "先看能不能靠重排放下", detail: "把最相关的经历提到前面。" },
      ],
    },
    fit_ladder: [],
    fit_room: {
      has_room: true,
      steps: 3,
      font_floor_px: 12,
      font_adjust_floor: 0.88,
      font_floor_note: "正文字号最多缩到 11px。",
    },
    ...overrides,
  };
}

/** 造一个逐档测量的假预览：按 css 决定这一档放不放得下。 */
function fakePreview(
  fitsAt: string | null,
  measurements: Record<string, number> = {},
): React.RefObject<ResumePreviewHandle | null> {
  const ref = createRef<ResumePreviewHandle>();
  (ref as { current: ResumePreviewHandle | null }).current = {
    measureWithProbe(css: string) {
      if (!css) return null;
      if (fitsAt !== null && css.includes(fitsAt)) {
        return { usedHeight: 2500, pageContentHeight: 2600, pageLimit: 1 };
      }
      return { usedHeight: measurements[css] ?? 2800, pageContentHeight: 2600, pageLimit: 1 };
    },
    // 拖动字号的即时反馈与诊断卡无关，给个空实现满足接口即可。
    setLiveProbe() {},
  };
  return ref;
}

function cardElement(props: Partial<React.ComponentProps<typeof ResumeLayoutDiagnosisCard>> = {}) {
  return (
    <AntdApp>
      <ResumeLayoutDiagnosisCard
        resumeId={7}
        measure={MEASURE}
        overflow
        previewRef={fakePreview(null)}
        layout={LAYOUT}
        onApplied={vi.fn()}
        onAddPage={vi.fn()}
        {...props}
      />
    </AntdApp>
  );
}

function renderCard(
  props: Partial<React.ComponentProps<typeof ResumeLayoutDiagnosisCard>> = {},
  { expand = true }: { expand?: boolean } = {},
) {
  const view = render(cardElement(props));
  if (!expand) return view;
  // 详情默认收起（2026-10-28）：关心正文的用例先点一下展开；"默认收起"本身由
  // 专门的一条用例守着。
  const toggle = screen.queryByRole("button", { name: t("resume.diagnosis.expand") });
  if (toggle) fireEvent.click(toggle);
  return view;
}

/**
 * 详情默认收起（2026-10-28）：标题与占用率一直可见，结论正文与优化候选要点一下才出来。
 * 断言正文的用例先点这一次——顺手把"默认收起"这条口径钉在这里。
 */
function expandDetails() {
  fireEvent.click(screen.getByRole("button", { name: t("resume.diagnosis.expand") }));
}

beforeEach(() => {
  apiMocks.analyzeResumeLayout.mockReset();
  apiMocks.updateResumeLayout.mockReset();
});

afterEach(cleanup);

describe("ResumeLayoutDiagnosisCard", () => {
  it("shows the diagnosis and the ordered suggestions", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(analysis());
    renderCard();

    expect(await screen.findByText("超出所选页数")).toBeInTheDocument();
    expect(screen.getByText("内容按当前版式需要 2 页，超过所选的 1 页。")).toBeInTheDocument();
    expect(screen.getByText("先看能不能靠重排放下")).toBeInTheDocument();
    expect(screen.getByText(/把最相关的经历提到前面/)).toBeInTheDocument();
  });

  it("把草稿版式一起送过去：诊断不能按记录里的旧值算", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(analysis());
    renderCard();

    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalled());
    const [, measure, layout] = apiMocks.analyzeResumeLayout.mock.calls[0];
    expect(measure).toMatchObject({
      used_height: 2800,
      page_content_height: 2600,
      page_limit: 1,
    });
    // 拖完滑块还没保存时，屏幕上这一版就是草稿值：`fit_room` 与优化器候选都是
    // "从当前版式再往紧收一档"，基准必须与用户看到的一致。
    expect(layout).toMatchObject({
      template: "elegant",
      format_name: "compact",
      font_scale: "large",
    });
  });

  it("高度没变、版式变了也要重算（否则面板整块不动）", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(analysis());
    const view = renderCard();
    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalledTimes(1));

    // 同一份测量，只把页边距 14 → 12：高度可能一点没变，但基准变了结论就得跟着变。
    // 2026-10-21 用户实测的"改参数、诊断不动"就发生在这一格。
    view.rerender(cardElement({ layout: { ...LAYOUT, format_config: { page_padding: 12 } } }));

    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(apiMocks.analyzeResumeLayout.mock.calls[1][2]).toMatchObject({
      format_config: { page_padding: 12 },
    });
  });

  it("最小页边距参与阶梯生成：改了它要带着 min_padding_mm 重算诊断（问题 17）", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(analysis());
    renderCard();
    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalledTimes(1));
    // 边距是**阶梯下界**（后端据此截断页边距档位），不能只在面板本地丢档。
    fireEvent.change(screen.getByLabelText(t("optimizer.minMargin")), {
      target: { value: "20" },
    });
    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalledTimes(2), {
      timeout: 3000,
    });
    expect(apiMocks.analyzeResumeLayout.mock.calls[1][3]).toBe(20);
  });

  it("默认收起详情：标题与占用率可见，结论正文要点一下才出来", async () => {
    const healthy = analysis();
    apiMocks.analyzeResumeLayout.mockResolvedValue({
      ...healthy,
      diagnosis: {
        ...healthy.diagnosis!,
        status: "healthy",
        status_label: "合适",
        fill: 0.9,
        summary: "占用 90%，留有余量。",
      },
    });
    renderCard({ overflow: false }, { expand: false });

    // 标题与状态一直在：用户得先知道"现在到底行不行"（用容器断言，避免新增中文 ByText）。
    await waitFor(() => expect(document.querySelector(".resume-diagnosis-head")).not.toBeNull());
    // 正文不在，直到点「展开详情」。
    expect(document.querySelector(".resume-diagnosis-summary")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("resume.diagnosis.expand") }));
    expect(document.querySelector(".resume-diagnosis-summary")?.textContent).toContain("留有余量");
  });

  it("hides the whole card when the diagnosis is unavailable and nothing looks wrong", async () => {
    // 诊断接口打不通、预览也没判定溢出时，整块消失——留一个只有标题的空面板
    // 只会让用户以为功能坏了。
    apiMocks.analyzeResumeLayout.mockRejectedValue(new Error("接口不可用"));
    renderCard({ overflow: false });

    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText("版面诊断")).not.toBeInTheDocument(), {
      timeout: 3000,
    });
  });

  it("keeps showing when the layout is healthy, because that answers 'is this OK'", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(
      analysis({
        diagnosis: {
          status: "healthy",
          status_label: "合适",
          summary: "正文占了 90%，版面合适。",
          fill: 0.9,
          pages_needed: 1,
          page_limit: 1,
          pages: [],
          suggestions: [
            { kind: "restructure", title: "占用 90%，保持即可", detail: "直接导出就好。" },
          ],
        },
      }),
    );
    renderCard({ overflow: false });

    expect(await screen.findByText("合适")).toBeInTheDocument();
    // 诊断是异步到的：这张卡在结果回来之前整块不渲染，所以"展开"只能等它出现后再点。
    expandDetails();
    expect(screen.getByText("占用 90%，保持即可")).toBeInTheDocument();
    // 放得下就不该出现旧「自动一页」按钮。
    expect(screen.queryByRole("button", { name: /自动一页/ })).not.toBeInTheDocument();
    // P2-8 补齐：健康态不出现任何「收紧 / 自动 / 一键」入口，也没有「增加到 N 页」。
    expect(
      screen.queryByRole("button", { name: /自动|收紧|一键|增加到 \d+ 页/ }),
    ).not.toBeInTheDocument();
  });

  it("旧「自动一页」按钮已收编：溢出且带收紧阶梯时诊断卡里也不再出现它", async () => {
    // 阶梯非空（正常溢出场景）：旧实现会在这里渲染一颗「自动一页」按钮。现在入口只剩
    // 制作台的「智能排版」，诊断卡里不能再冒第二颗。
    apiMocks.analyzeResumeLayout.mockResolvedValue(
      analysis({
        fit_ladder: [
          {
            key: "padding",
            label: "页边距收到 12mm",
            config: { page_padding: 12 },
            css: "padding: 12mm",
          },
          {
            key: "font_scale_adjust",
            label: "字号收到 0.88 倍",
            config: { font_scale_adjust: 0.88 },
            css: "font",
          },
        ],
      }),
    );
    renderCard();

    // 展开详情后优化器候选会渲染；旧「自动一页」按钮在哪里都不该出现。
    await waitFor(() => expect(apiMocks.analyzeResumeLayout).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: t("resume.diagnosis.autofit") })).toBeNull();
    expect(screen.queryByRole("button", { name: /自动一页/ })).toBeNull();
    // 写回 PATCH 的旧路径也不应再被诊断卡触发。
    expect(apiMocks.updateResumeLayout).not.toHaveBeenCalled();
  });

  it("keeps telling the user about overflow when the diagnosis request fails", async () => {
    apiMocks.analyzeResumeLayout.mockRejectedValue(new Error("接口不可用"));
    renderCard({ overflow: true });

    // 只是静默地不显示面板，用户会以为版面没问题。
    expect(await screen.findByText(/内容超出了 1 页/)).toBeInTheDocument();
  });

  it("offers adding a page with the floor note", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(analysis());
    const onAddPage = vi.fn();
    renderCard({ onAddPage });

    expect(await screen.findByText(/最多缩到 11px/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /增加到 2 页/ }));
    expect(onAddPage).toHaveBeenCalled();
  });

  it("disabled 时「增加到 N 页」按钮不可点（P2-8 补齐）", async () => {
    apiMocks.analyzeResumeLayout.mockResolvedValue(analysis());
    renderCard({ disabled: true });

    expect(await screen.findByRole("button", { name: /增加到 2 页/ })).toBeDisabled();
  });
});
