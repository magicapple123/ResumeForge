// SPDX-License-Identifier: Apache-2.0
/**
 * 011 二次返工批 3：P1-N3 自检窗口外部改 layout 立即取消 + P1-N4 同引用 measure 不死等不误报。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { ResumeLayout } from "../../../../types";
import type { ResumeDocument } from "../../../../types/resumeDocument";
import type { LayoutMeasure } from "../../../../utils/resumeLayoutMeasure";
import type { ResumePreviewHandle } from "../../preview/ResumePreview";
import { resetWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import {
  cand,
  LAYOUT,
  makePreview,
  planOf,
  renderControl,
  runButton,
  seedMeasure,
} from "../../../../test/smartLayoutControlHarness";
import SmartLayoutControl from "./SmartLayoutControl";

const apiMocks = vi.hoisted(() => ({ requestFillPlan: vi.fn(), requestFillPlanPick: vi.fn() }));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
const paginationMocks = vi.hoisted(() => ({ fetchPaginationReport: vi.fn() }));
vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);
vi.mock("../../pagination/paginationReport", () => paginationMocks);

const DOC = { sections: [] } as unknown as ResumeDocument;

function minimalReport(pagesNeeded: number | null) {
  return {
    pages: 1,
    pagesNeeded,
    pageLimit: 1,
    pageLimitIsUnlimited: false,
    overflow: false,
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
  llmMocks.getLLMConfig.mockReset();
  llmMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "", api_key: "" });
  paginationMocks.fetchPaginationReport.mockReset();
  seedMeasure(2800);
});

afterEach(() => {
  cleanup();
  resetWorkbenchLayout();
});

describe("P1-N4 同引用 measure 不变化时纯读自检直接报 applied 不等超时", () => {
  it("store measure 引用不变，但 measureCurrent 返回 fits 时快速返回 done 且无 self-check 黄条", async () => {
    const t1 = cand("r1", { css: "/* same-h */" });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1]));
    const base = makePreview({ "/* same-h */": 2350 }, { used: 2800 });
    const measureCurrent = vi.fn((): LayoutMeasure => ({
      usedHeight: 2350,
      pageContentHeight: 2600,
      pageLimit: 1,
    }));
    const ref = createRef<ResumePreviewHandle>();
    (ref as { current: ResumePreviewHandle | null }).current = {
      ...base.ref.current!,
      measureCurrent,
    };
    // 用 60s 的 settleTimeout 把「快速路径」与「等超时」拉开：若实现退回去等 settle 超时，
    // 这里的 5s 查找一定超时失败；不再用墙钟差值（慢 runner 上正确路径也可能渲染近 1s，2026-12-25 CI 实测）。
    renderControl({ previewRef: ref, settleTimeoutMs: 60_000, onChangeSpy: () => {} });

    fireEvent.click(runButton());
    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 90 }), undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
    expect(measureCurrent).toHaveBeenCalled();
    expect(base.probe.mock.calls.map(([css]) => css)).toEqual(["/* same-h */"]);
    expect(screen.queryByText(t("workbench.smartLayout.appliedMismatch", { fill: 90 }))).toBeNull();
  });
});

describe("P1-N3 自检窗口内外部手改 layout 立即中止且不写结果", () => {
  function setupRaceHost() {
    let externalSetDraft: ((next: ResumeLayout) => void) | null = null;
    let appliedDraft: ResumeLayout | null = null;
    const t1 = cand("r1", { css: "/* lock-css */" });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([t1]));
    const signals: Array<AbortSignal | undefined> = [];
    let callIdx = 0;
    let releaseSecond: ((value: ReturnType<typeof minimalReport>) => void) | null = null;
    paginationMocks.fetchPaginationReport.mockImplementation(
      (_id: number, _body: unknown, signal?: AbortSignal) => {
        signals.push(signal);
        callIdx += 1;
        if (callIdx === 1) return Promise.resolve(minimalReport(null));
        return new Promise((resolve) => {
          releaseSecond = resolve;
        });
      },
    );
    const base = makePreview({ "/* lock-css */": 2350 }, { used: 2800 });
    const ref = createRef<ResumePreviewHandle>();
    (ref as { current: ResumePreviewHandle | null }).current = {
      ...base.ref.current!,
      measureCurrent: () => ({ usedHeight: 2350, pageContentHeight: 2600, pageLimit: 1 }),
    };

    function RealHost() {
      const [draft, setDraft] = useState<ResumeLayout>(LAYOUT);
      useEffect(() => {
        externalSetDraft = (next) => setDraft(next);
      }, []);
      return (
        <AntdApp>
          <SmartLayoutControl
            resumeId={7}
            layout={draft}
            document={DOC}
            previewRef={ref}
            onChange={(next) => {
              appliedDraft = next;
              setDraft(next);
            }}
            settleTimeoutMs={1000}
          />
        </AntdApp>
      );
    }

    return {
      ref,
      signals,
      mount: () => render(<RealHost />),
      externalEdit: () => {
        const baseDraft = appliedDraft ?? LAYOUT;
        act(() => {
          externalSetDraft?.({
            ...baseDraft,
            format_config: { ...baseDraft.format_config, line_height: 1.13 },
          });
        });
      },
      releasePdf: () => {
        act(() => releaseSecond?.(minimalReport(1)));
      },
    };
  }

  it("写回后挂起在第二次 PDF 复核时外部改 layout：signal aborted 且不写任何结果条", async () => {
    const h = setupRaceHost();
    const view = h.mount();
    fireEvent.click(runButton());
    await waitFor(() => expect(h.signals.length).toBe(2), { timeout: 3000 });
    expect(h.signals[1]?.aborted).toBe(false);

    h.externalEdit();
    await waitFor(() => expect(h.signals[1]?.aborted).toBe(true));
    h.releasePdf();
    await new Promise((r) => setTimeout(r, 80));

    const root = view.container.querySelector("[data-smart-layout]");
    expect(root?.querySelector(".ant-alert")).toBeNull();
    expect(root?.querySelector('[role="status"]')).toBeNull();
  });

  it("对照组：无外部改动时正常写回完成并显示 applied（预期写回自身不误取消）", async () => {
    const h = setupRaceHost();
    h.mount();
    fireEvent.click(runButton());
    await waitFor(() => expect(h.signals.length).toBe(2), { timeout: 3000 });
    h.releasePdf();
    expect(
      await screen.findByText(t("workbench.smartLayout.done", { limit: 1, fill: 90 }), undefined, {
        timeout: 3000,
      }),
    ).toBeInTheDocument();
    expect(h.signals[1]?.aborted).toBeFalsy();
  });
});
