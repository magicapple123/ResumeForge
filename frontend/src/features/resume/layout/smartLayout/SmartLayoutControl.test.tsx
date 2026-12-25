// SPDX-License-Identifier: Apache-2.0
/**
 * 制作台「智能排版」组件：状态机、写回、自检、撤销与禁用条件。
 *
 * 重点钉住手册 §7 的硬防线：点击用当前草稿现算、只调一次 onChange 且只动 format_config、
 * 绝不调 updateResumeLayout PATCH、写回后必须重排自检（实测不符不报成功）、各种禁用与
 * 竞态都有明确终态。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { ResumeFillPlan, ResumeLayout } from "../../../../types";
import { resetWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import {
  CAND_CONFIG_1,
  LAYOUT,
  Harness,
  cand,
  makePreview,
  planOf,
  reflow,
  renderControl,
  runButton,
  seedMeasure,
} from "../../../../test/smartLayoutControlHarness";

const apiMocks = vi.hoisted(() => ({
  requestFillPlan: vi.fn(),
  requestFillPlanPick: vi.fn(),
  updateResumeLayout: vi.fn(),
  analyzeResumeLayout: vi.fn(),
  renderResume: vi.fn(),
}));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);

const EXTREME_CONFIRM = t("workbench.smartLayout.extremeConfirmBody", {
  pages: 1,
  fontPx: 5,
  lineHeight: 0.9,
  gap: 0.3,
  padding: 0,
});

beforeEach(() => {
  apiMocks.requestFillPlan.mockReset();
  apiMocks.requestFillPlanPick.mockReset();
  apiMocks.updateResumeLayout.mockReset();
  llmMocks.getLLMConfig.mockReset();
  llmMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "", api_key: "" });
  seedMeasure(2800);
});

afterEach(() => {
  cleanup();
  resetWorkbenchLayout();
});

describe("SmartLayoutControl — 常规收紧", () => {
  it("applies the chosen candidate with one onChange, no PATCH, and reports the verified fill", async () => {
    const t1 = cand("regular-1-gap", { config: { ...CAND_CONFIG_1, section_gap: 1.35 } });
    const t2 = cand("regular-2-gap");
    const e1 = cand("expand-1-gap", { direction: "expand", css: "/* expand-1-gap */" });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2, e1]));
    const rendered = { used: 2800 as number | null };
    const { ref, probe } = makePreview(
      { [t1.css]: 2700, [t2.css]: 2400, [e1.css]: 3100 },
      rendered,
    );
    const { onChangeSpy, onUndo } = renderControl({
      previewRef: ref,
      onChangeSpy: (next) =>
        reflow(rendered, next.format_config?.section_gap === 1.2 ? 2400 : 2650),
    });

    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 })),
    ).toBeInTheDocument();
    // 请求体带的是当前草稿版式 + extreme:false。
    expect(apiMocks.requestFillPlan).toHaveBeenCalledTimes(1);
    expect(apiMocks.requestFillPlan).toHaveBeenCalledWith(
      7,
      {
        template: "elegant",
        format_name: "compact",
        font_scale: "large",
        format_config: LAYOUT.format_config,
        page_limit: 1,
        extreme: false,
      },
      expect.any(AbortSignal), // P2-N3：计划请求透传 run 的 AbortSignal 以便真取消 HTTP
    );
    // 探针只在写回前的候选搜索阶段注入（超页只量收紧档、目标 health 早停，e1 放大档不浪费实测）；
    // 写回后自检改用纯读量高 / store 同源 measure，绝不再调 measureWithProbe 重注旧 CSS（P2-N4）。
    expect(probe.mock.calls.map(([css]) => css)).toEqual([t1.css, t2.css]);
    // 只写草稿一次：合并候选四旋钮、拉平分边页边距、保留其它键与其它版式字段。
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    const next = onChangeSpy.mock.calls[0][0] as ResumeLayout;
    expect(next).toMatchObject({
      template: "elegant",
      format_name: "compact",
      page_limit: 1,
      font_scale: "large",
      language: "zh-CN",
    });
    expect(next.format_config).toEqual({
      photo_scale: 0.9,
      accent: "#123456",
      section_order: ["skills", "experience"],
      page_padding: 12,
      section_gap: 1.2,
      line_height: 1.5,
      font_scale_adjust: 0.94,
    });
    expect(Object.keys(next.format_config ?? {}).some((k) => k.startsWith("page_padding_"))).toBe(
      false,
    );
    expect(apiMocks.updateResumeLayout).not.toHaveBeenCalled();
    // 撤销：调 onUndo 并清掉结果行。
    fireEvent.click(screen.getByRole("button", { name: t("workbench.smartLayout.undo") }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 }))).toBeNull();
  });

  it("reports already-healthy layouts without touching the layout", async () => {
    apiMocks.requestFillPlan.mockResolvedValue(planOf([cand("regular-1-gap")]));
    const rendered = { used: 2400 as number | null };
    const { ref } = makePreview({ "/* regular-1-gap */": 2300 }, rendered);
    seedMeasure(2400);
    const { onChangeSpy } = renderControl({ previewRef: ref });

    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.alreadyDone", { fill: 92 })),
    ).toBeInTheDocument();
    expect(onChangeSpy).not.toHaveBeenCalled();
  });
});

describe("SmartLayoutControl — 极限确认与常驻警示", () => {
  it("asks before extreme, cancels cleanly, then applies after confirmation with a persistent warning", async () => {
    const t1 = cand("regular-1-gap", { config: { ...CAND_CONFIG_1, section_gap: 1.35 } });
    const t2 = cand("regular-2-gap");
    const x1 = cand("extreme-1", { tier: "extreme", css: "/* extreme-1 */" });
    apiMocks.requestFillPlan.mockResolvedValueOnce(planOf([t1, t2]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2700, [t2.css]: 2650, [x1.css]: 2540 }, rendered);
    const { onChangeSpy, onUndo } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2540),
    });

    fireEvent.click(runButton());
    const confirm = await screen.findByText(EXTREME_CONFIRM);
    expect(confirm.textContent).toContain("字号约 5px");
    expect(confirm.textContent).toContain("行高 0.9");
    expect(confirm.textContent).toContain("区块间距 0.3");
    expect(confirm.textContent).toContain("页边距 0mm");
    expect(onChangeSpy).not.toHaveBeenCalled();

    // 取消：不发第二次请求、不改版式。
    // antd 会给两字中文按钮自动插空格（「取 消」），所以用正则匹配。
    fireEvent.click(screen.getByRole("button", { name: /取\s*消/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(apiMocks.requestFillPlan).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).not.toHaveBeenCalled();

    // 常规档放不下但后端带回了极限档候选（非极限模式下只做实测、不会直接应用）。
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2, x1]));
    // 再点一次并确认 → extreme:true 请求 → 应用极限档 → 常驻黄条 + 撤销。
    fireEvent.click(runButton());
    await screen.findByRole("alertdialog");
    fireEvent.click(
      screen.getByRole("button", { name: t("workbench.smartLayout.extremeConfirmOk") }),
    );
    // 常驻黄条报的是**实际应用的这一档**（x1 = CAND_CONFIG_1：18px × 0.94 = 16.92px），
    // 不是 plan.extreme_effect 的极限地板（5px）——实机曾因此把 12.32px 误报成 5px。
    expect(
      await screen.findByText(
        t("workbench.smartLayout.extremeApplied", {
          fontPx: 16.92,
          lineHeight: 1.5,
          padding: 12,
        }),
      ),
    ).toBeInTheDocument();
    const extremeCall = apiMocks.requestFillPlan.mock.calls.find(
      ([, body]) => body?.extreme === true,
    );
    expect(extremeCall?.[1]).toMatchObject({ extreme: true, page_limit: 1 });
    // 2540/2600≈97.7% 高于 dense 0.96 不在健康带内：按可接受带显示「已尽量铺满」（健康带为 82%~96%）。
    expect(screen.getByText(t("workbench.smartLayout.partial", { fill: 98 }))).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy.mock.calls[0][0].format_config).toMatchObject({
      page_padding: 12,
      section_gap: 1.2,
      line_height: 1.5,
      font_scale_adjust: 0.94,
    });
    fireEvent.click(screen.getByRole("button", { name: t("workbench.smartLayout.undo") }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("applies the tightest extreme candidate and says plainly when it still overflows", async () => {
    const t1 = cand("regular-1-gap");
    const x1 = cand("extreme-1", { tier: "extreme", css: "/* extreme-1 */" });
    const x2 = cand("extreme-2", { tier: "extreme", css: "/* extreme-2 */" });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, x1, x2]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2800, [x1.css]: 2750, [x2.css]: 2700 }, rendered);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2700),
    });

    fireEvent.click(runButton());
    await screen.findByRole("alertdialog");
    fireEvent.click(
      screen.getByRole("button", { name: t("workbench.smartLayout.extremeConfirmOk") }),
    );

    expect(
      await screen.findByText(t("workbench.smartLayout.stillOver", { over: 1 })),
    ).toBeInTheDocument();
    // 应用的必须是最紧的那一档（x2），而不是放弃或谎报成功。
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy.mock.calls[0][0].format_config).toEqual(CAND_CONFIG_1);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("SmartLayoutControl — 放大与内容较少", () => {
  it("expands sparse content to the largest step that stays within the page limit", async () => {
    const e1 = cand("expand-1-gap", { direction: "expand", css: "/* expand-1-gap */" });
    const e2 = cand("expand-2-gap", {
      direction: "expand",
      css: "/* expand-2-gap */",
      config: { ...CAND_CONFIG_1, section_gap: 1.6, line_height: 1.6 },
    });
    const e3 = cand("expand-3-gap", {
      direction: "expand",
      css: "/* expand-3-gap */",
      config: { ...CAND_CONFIG_1, section_gap: 1.8, line_height: 1.9 },
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([cand("regular-1-gap"), e1, e2, e3]));
    const rendered = { used: 1400 as number | null };
    const { ref } = makePreview(
      {
        "/* expand-1-gap */": 1700,
        "/* expand-2-gap */": 1900,
        "/* expand-3-gap */": 2100,
        "/* regular-1-gap */": 1200,
      },
      rendered,
    );
    seedMeasure(1400);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2100),
    });

    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.partial", { fill: 81 })),
    ).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy.mock.calls[0][0].format_config).toEqual({
      ...CAND_CONFIG_1,
      section_gap: 1.8,
      line_height: 1.9,
    });
  });

  it("applies the largest expansion and still says the content is sparse when below 70%", async () => {
    const e1 = cand("expand-1-gap", {
      direction: "expand",
      css: "/* e1 */",
      config: { ...CAND_CONFIG_1, section_gap: 1.7 },
    });
    const e2 = cand("expand-2-gap", {
      direction: "expand",
      css: "/* e2 */",
      config: { ...CAND_CONFIG_1, section_gap: 1.9 },
    });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([e1, e2]));
    const rendered = { used: 800 as number | null };
    const { ref } = makePreview({ "/* e1 */": 1000, "/* e2 */": 1200 }, rendered);
    seedMeasure(800);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 1200),
    });

    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.tooLittle", { fill: 46 })),
    ).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy.mock.calls[0][0].format_config).toMatchObject({ section_gap: 1.9 });
  });
});

describe("SmartLayoutControl — 写回后自检与失败终态", () => {
  it("does not claim success when the post-apply reflow still overflows", async () => {
    const t1 = cand("regular-1-gap");
    const t2 = cand("regular-2-gap");
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2700, [t2.css]: 2400 }, rendered);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      // 写回后重新排版实测仍要 2 页（上限 1）。
      onChangeSpy: () => reflow(rendered, 2760),
    });

    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.appliedStillOver", { pages: 2, limit: 1 })),
    ).toBeInTheDocument();
    expect(screen.getByText(t("workbench.smartLayout.appliedButOver"))).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(
      screen.getByRole("button", { name: t("workbench.smartLayout.retry") }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: t("workbench.smartLayout.undo") }),
    ).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
  });

  it("flags a mismatch when the measured band differs from the expected band", async () => {
    apiMocks.requestFillPlan.mockResolvedValue(planOf([cand("regular-1-gap")]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ "/* regular-1-gap */": 2400 }, rendered);
    renderControl({
      previewRef: ref,
      // 期望健康带 92%，实测却只剩 65%（可接受带）：与预期不符。
      onChangeSpy: () => reflow(rendered, 1700),
    });

    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.appliedMismatch", { fill: 65 })),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stops with an inline error when the preview cannot be measured, without writing anything", async () => {
    apiMocks.requestFillPlan.mockResolvedValue(planOf([cand("regular-1-gap")]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ "/* regular-1-gap */": null }, rendered);
    const { onChangeSpy } = renderControl({ previewRef: ref });

    fireEvent.click(runButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("workbench.smartLayout.probeFailed"),
    );
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it("shows an inline error when the plan request fails", async () => {
    apiMocks.requestFillPlan.mockRejectedValue(new Error("网络开小差了"));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({}, rendered);
    const { onChangeSpy } = renderControl({ previewRef: ref });

    fireEvent.click(runButton());

    expect(await screen.findByRole("alert")).toHaveTextContent("网络开小差了");
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it("ignores double clicks while a run is in flight", async () => {
    let resolvePlan: (plan: ResumeFillPlan) => void = () => {};
    apiMocks.requestFillPlan.mockReturnValue(new Promise<ResumeFillPlan>((r) => (resolvePlan = r)));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ "/* regular-1-gap */": 2400 }, rendered);
    const { onChangeSpy } = renderControl({
      previewRef: ref,
      onChangeSpy: () => reflow(rendered, 2400),
    });

    fireEvent.click(runButton());
    fireEvent.click(runButton());
    expect(apiMocks.requestFillPlan).toHaveBeenCalledTimes(1);
    resolvePlan(planOf([cand("regular-1-gap")]));
    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 })),
    ).toBeInTheDocument();
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
  });

  it("drops a stale run when the layout changes mid-flight", async () => {
    let resolvePlan: (plan: ResumeFillPlan) => void = () => {};
    apiMocks.requestFillPlan.mockReturnValue(new Promise<ResumeFillPlan>((r) => (resolvePlan = r)));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ "/* regular-1-gap */": 2400 }, rendered);
    const { view, onChangeSpy } = renderControl({ previewRef: ref });

    fireEvent.click(runButton());
    view.rerender(
      <AntdApp>
        <Harness
          previewRef={ref}
          overrideLayout={{ ...LAYOUT, page_limit: 2 }}
          onChangeSpy={onChangeSpy}
        />
      </AntdApp>,
    );
    resolvePlan(planOf([cand("regular-1-gap")]));
    await new Promise((r) => setTimeout(r, 30));

    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
    expect(runButton()).toBeEnabled();
  });
});

describe("SmartLayoutControl — 禁用与不渲染", () => {
  it("renders nothing for read-only hosts or missing resume ids", () => {
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({}, rendered);
    const first = renderControl({ previewRef: ref, readOnly: true });
    expect(first.view.container.querySelector("[data-smart-layout]")).toBeNull();
    cleanup();
    const second = renderControl({ previewRef: ref, resumeId: null });
    expect(second.view.container.querySelector("[data-smart-layout]")).toBeNull();
  });

  it("disables the button for unlimited page limits with the right reason", async () => {
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({}, rendered);
    renderControl({ previewRef: ref, initialLayout: { ...LAYOUT, page_limit: 0 } });

    const button = runButton();
    expect(button).toBeDisabled();
    expect(document.querySelector("[data-smart-layout]")?.getAttribute("data-blocked-reason")).toBe(
      "unlimitedDisabled",
    );
    fireEvent.mouseEnter(document.querySelector(".resume-wb-smart-layout-action") as Element);
    expect(
      await screen.findByText(t("workbench.smartLayout.unlimitedDisabled")),
    ).toBeInTheDocument();
  });

  it("disables the button while the layout has not been measured yet", async () => {
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({}, rendered);
    resetWorkbenchLayout();
    renderControl({ previewRef: ref });

    const button = runButton();
    expect(button).toBeDisabled();
    expect(document.querySelector("[data-smart-layout]")?.getAttribute("data-blocked-reason")).toBe(
      "noMeasure",
    );
    fireEvent.mouseEnter(document.querySelector(".resume-wb-smart-layout-action") as Element);
    expect(await screen.findByText(t("workbench.smartLayout.noMeasure"))).toBeInTheDocument();
  });

  it("disables the button while relayouting or when the host forbids it", () => {
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({}, rendered);
    const first = renderControl({ previewRef: ref, relayouting: true });
    expect(runButton()).toBeDisabled();
    first.view.unmount();
    renderControl({ previewRef: ref, disabled: true });
    expect(runButton()).toBeDisabled();
  });
});
