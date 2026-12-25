// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」可用性专项（手册 §7 ⒝/⒞）：落盘一致性、改完参数立刻点、运行状态外传。
 *
 * ⒟ 字段守护与 ⒠ 探针同源已在 SmartLayoutControl.test.tsx 的首个用例里逐项断言。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { ResumeFillPlan, ResumeLayout } from "../../../../types";
import type { ResumePreviewHandle } from "../../preview/ResumePreview";
import { resetWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import SmartLayoutControl from "./SmartLayoutControl";
import {
  BASE_CONFIG,
  CAND_CONFIG_1,
  Harness,
  LAYOUT,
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
}));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);

const t1 = cand("regular-1-gap");
const t2 = cand("regular-2-gap");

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

describe("SmartLayoutControl — 落盘一致性（⒝）", () => {
  it("keeps the applied typography after remounting with the saved layout", async () => {
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2700, [t2.css]: 2400 }, rendered);
    const first = renderControl({ previewRef: ref, onChangeSpy: () => reflow(rendered, 2400) });

    fireEvent.click(runButton());
    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 })),
    ).toBeInTheDocument();
    const saved = first.onChangeSpy.mock.calls[0][0] as ResumeLayout;
    expect(saved.format_config).toEqual({
      photo_scale: 0.9,
      accent: "#123456",
      section_order: ["skills", "experience"],
      page_padding: 12,
      section_gap: 1.2,
      line_height: 1.5,
      font_scale_adjust: 0.94,
    });
    first.view.unmount();

    // 模拟「保存修改 → 关闭 → 重开」：新挂载的控件拿到的是保存后的 layout，实测也按重排后的高度。
    seedMeasure(2400);
    apiMocks.requestFillPlan.mockClear();
    const reopened = renderControl({ previewRef: ref, initialLayout: saved });
    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.alreadyDone", { fill: 92 })),
    ).toBeInTheDocument();
    expect(apiMocks.requestFillPlan).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ format_config: saved.format_config, page_limit: 1 }),
      expect.any(AbortSignal),
    );
    expect(reopened.onChangeSpy).not.toHaveBeenCalled();
    expect(apiMocks.updateResumeLayout).not.toHaveBeenCalled();
  });

  it("rolls the draft layout back to the pre-apply one when undo is clicked", async () => {
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1, t2]));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2700, [t2.css]: 2400 }, rendered);
    const savedBefore: ResumeLayout[] = [];
    const onUndoSpy = vi.fn();

    function UndoHost({
      previewRef,
      onChangeSpy,
      spy,
    }: {
      previewRef: RefObject<ResumePreviewHandle | null>;
      onChangeSpy: (next: ResumeLayout) => void;
      spy: () => void;
    }) {
      const [layout, setLayout] = useState(LAYOUT);
      const [before, setBefore] = useState<ResumeLayout | null>(null);
      return (
        <>
          <span data-testid="draft-config">{JSON.stringify(layout.format_config)}</span>
          <SmartLayoutControl
            resumeId={7}
            layout={layout}
            previewRef={previewRef}
            onChange={(next) => {
              setBefore(layout);
              onChangeSpy(next);
              setLayout(next);
            }}
            onUndo={() => {
              spy();
              if (before) setLayout(before);
            }}
            settleTimeoutMs={20}
          />
        </>
      );
    }

    render(
      <AntdApp>
        <UndoHost
          previewRef={ref}
          onChangeSpy={(next) => {
            savedBefore.push(next);
            reflow(rendered, 2400);
          }}
          spy={onUndoSpy}
        />
      </AntdApp>,
    );
    fireEvent.click(runButton());
    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 })),
    ).toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId("draft-config").textContent ?? "{}")).toEqual({
      ...CAND_CONFIG_1,
    });

    fireEvent.click(screen.getByRole("button", { name: t("workbench.smartLayout.undo") }));

    expect(onUndoSpy).toHaveBeenCalledTimes(1);
    // 撤销只回退草稿：版式回到排满前的原样（含被拉平前的分边页边距）。
    expect(JSON.parse(screen.getByTestId("draft-config").textContent ?? "{}")).toEqual(BASE_CONFIG);
    expect(screen.queryByText(t("workbench.smartLayout.done", { limit: 1, fill: 92 }))).toBeNull();
  });
});

describe("SmartLayoutControl — 立即点击与运行态（⒞）", () => {
  it("sends the freshest draft layout when clicked right after a parameter change", async () => {
    apiMocks.requestFillPlan.mockResolvedValue(planOf([]));
    const rendered = { used: 2400 as number | null };
    const { ref } = makePreview({}, rendered);
    seedMeasure(2400);
    const { view, onChangeSpy } = renderControl({ previewRef: ref });
    const nextLayout: ResumeLayout = {
      ...LAYOUT,
      page_limit: 2,
      format_config: { ...BASE_CONFIG, section_gap: 1.25, page_padding_top: 6 },
    };

    view.rerender(
      <AntdApp>
        <Harness previewRef={ref} overrideLayout={nextLayout} onChangeSpy={onChangeSpy} />
      </AntdApp>,
    );
    fireEvent.click(runButton());

    expect(
      await screen.findByText(t("workbench.smartLayout.alreadyDone", { fill: 92 })),
    ).toBeInTheDocument();
    expect(apiMocks.requestFillPlan).toHaveBeenCalledTimes(1);
    expect(apiMocks.requestFillPlan).toHaveBeenCalledWith(
      7,
      {
        template: "elegant",
        format_name: "compact",
        font_scale: "large",
        format_config: nextLayout.format_config,
        page_limit: 2,
        extreme: false,
      },
      expect.any(AbortSignal),
    );
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it("tells the host when a run starts and finishes so page-limit controls can be locked", async () => {
    let resolvePlan: (plan: ResumeFillPlan) => void = () => {};
    apiMocks.requestFillPlan.mockReturnValue(new Promise<ResumeFillPlan>((r) => (resolvePlan = r)));
    const rendered = { used: 2800 as number | null };
    const { ref } = makePreview({ [t1.css]: 2400 }, rendered);
    const onRunningChange = vi.fn();
    renderControl({
      previewRef: ref,
      onRunningChange,
      onChangeSpy: () => reflow(rendered, 2400),
    });

    fireEvent.click(runButton());
    await waitFor(() => expect(onRunningChange).toHaveBeenLastCalledWith(true));
    resolvePlan(planOf([t1]));
    await waitFor(() => expect(onRunningChange).toHaveBeenLastCalledWith(false));
  });
});
