// SPDX-License-Identifier: Apache-2.0
/**
 * 011 二次返工批 1：P1-N1 放大首档越页早停与诚实终态 + P2-N1 健康带上界/health 早停/maxProbes。
 */
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../../i18n";
import type { ResumeFillCandidate, ResumeLayout } from "../../../../types";
import { resetWorkbenchLayout } from "../../editor/workbenchLayoutStore";
import {
  cand,
  makePreview,
  planOf,
  renderControl,
  runButton,
  seedMeasure,
} from "../../../../test/smartLayoutControlHarness";
import { bandOf, measureFill, pickTighten, shouldStopProbe } from "./smartLayoutPlan";
import { runSmartLayoutPlan } from "./smartLayoutRunner";

const apiMocks = vi.hoisted(() => ({ requestFillPlan: vi.fn(), requestFillPlanPick: vi.fn() }));
const llmMocks = vi.hoisted(() => ({ getLLMConfig: vi.fn() }));
vi.mock("../../../../api/resumes", () => apiMocks);
vi.mock("../../../../api/settings", () => llmMocks);

const T = { sparse: 0.82, dense: 0.96, min_acceptable: 0.7 };
const PAGE = 2000;

function mc(
  key: string,
  fill: number,
  direction: "tighten" | "expand" = "tighten",
): ReturnType<typeof measureFill> & ResumeFillCandidate {
  const base: ResumeFillCandidate = {
    key,
    label: key,
    direction,
    tier: "regular",
    css: `/* ${key} */`,
    config: { font_scale_adjust: direction === "expand" ? 1.1 : 0.9 },
    changes: [],
  };
  return { ...base, ...measureFill(PAGE * fill, PAGE, 1) };
}

beforeEach(() => {
  apiMocks.requestFillPlan.mockReset();
  apiMocks.requestFillPlanPick.mockReset();
  llmMocks.getLLMConfig.mockReset();
  llmMocks.getLLMConfig.mockResolvedValue({ base_url: "", model: "", api_key: "" });
  seedMeasure(2106);
});

afterEach(() => {
  cleanup();
  resetWorkbenchLayout();
});

describe("P2-N1 健康带上下界与 pickTighten / shouldStopProbe", () => {
  it("0.88 与 0.99 都 fits 时优先选健康带内 0.88；全 >0.96 时挑最接近 dense 安全边的档", () => {
    expect(pickTighten([mc("r-full", 0.99), mc("r-88", 0.88)], T)?.key).toBe("r-88");
    expect(pickTighten([mc("o99", 0.99), mc("o97", 0.97)], T)?.key).toBe("o97");
    expect(pickTighten([mc("a78", 0.78), mc("a8", 0.8)], T)?.key).toBe("a8");
  });

  it("tighten 前 3 个 fits 在 acceptable 带时不早停，第 4 个 health 收满 targetHealthCount=1 才停", () => {
    const stops: boolean[] = [];
    let healthCount = 0;
    [0.8, 0.79, 0.805, 0.88].forEach((fill, idx) => {
      const o = measureFill(PAGE * fill, PAGE, 1);
      if (o.fits && bandOf(o.lastFill, T) === "health") healthCount += 1;
      stops.push(shouldStopProbe("tighten", o, healthCount, T, 1, idx + 1, 12));
    });
    expect(stops).toEqual([false, false, false, true]);
  });

  it("tighten 全在 acceptable 带时受 maxProbes=12 硬上限保护", () => {
    const o = measureFill(PAGE * 0.78, PAGE, 1);
    expect(shouldStopProbe("tighten", o, 0, T, 1, 11, 12)).toBe(false);
    expect(shouldStopProbe("tighten", o, 0, T, 1, 12, 12)).toBe(true);
  });

  it("expand 首档越页即停（单调放大后续档只会更超）或 >=dense 停", () => {
    const o = measureFill(PAGE * 1.01, PAGE, 1);
    expect(o.fits).toBe(false);
    expect(shouldStopProbe("expand", o, 0, T, 1, 1, 12)).toBe(true);
    const h = measureFill(PAGE * 0.96, PAGE, 1);
    expect(shouldStopProbe("expand", h, 1, T, 1, 3, 12)).toBe(true);
  });
});

describe("P1-N1 放大首档越页 runner 与组件诚实结果", () => {
  const layout: ResumeLayout = {
    template: "minimal",
    format_name: "standard",
    font_scale: "standard",
    page_limit: 1,
    language: "zh-CN",
    format_config: {},
  };

  it("runSmartLayoutPlan：lastFill=0.81 首档放大越页时只探 1 档并返回 expand-not-possible", async () => {
    const expandCands = Array.from({ length: 15 }, (_, i) =>
      cand(`e-${i + 1}`, { direction: "expand", css: `/* exp-${i + 1} */` }),
    );
    const probe = vi.fn(() => ({ usedHeight: PAGE * 1.02, pageContentHeight: PAGE, pageLimit: 1 }));
    const controller = new AbortController();
    const outcome = await runSmartLayoutPlan({
      mode: "normal",
      layout,
      plan: planOf(expandCands),
      pageLimit: 1,
      currentMeasure: { usedHeight: PAGE * 0.81, pageContentHeight: PAGE, pageLimit: 1 },
      measureWithProbe: probe,
      aiPick: false,
      requestPick: async () => ({ choice: "", reason: "" }),
      signal: controller.signal,
      isCurrent: () => true,
    });
    expect(probe.mock.calls.length).toBeLessThanOrEqual(2); // 首档即停（最多 1~2 档确认，绝不整列 15 档）
    expect(probe.mock.calls.length).toBe(1);
    expect(outcome.kind).toBe("expand-not-possible");
  });

  it("组件：放大无可行档时显示保持当前版式不变文案，不出现放大到上限仍只占，且 onChange 未调用", async () => {
    const PAGE_H = 2600;
    // 初始 0.81 偏空（<0.82），进入放大分支
    seedMeasure(PAGE_H * 0.81);
    const e1 = cand("expand-1", { direction: "expand", css: "/* exp-a */" });
    const e2 = cand("expand-2", { direction: "expand", css: "/* exp-b */" });
    apiMocks.requestFillPlan.mockResolvedValue(planOf([e1, e2]));
    const { ref, probe } = makePreview(
      { "/* exp-a */": PAGE_H * 1.02, "/* exp-b */": PAGE_H * 1.05 },
      {
        used: PAGE_H * 0.81,
      },
    );
    const { onChangeSpy } = renderControl({ previewRef: ref });
    fireEvent.click(runButton());

    expect(await screen.findByText(t("workbench.smartLayout.expandCannot"))).toBeInTheDocument();
    expect(screen.queryByText(t("workbench.smartLayout.tooLittle", { fill: 81 }))).toBeNull();
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(probe.mock.calls.length).toBe(1); // 只探首档，不跑整列
  });
});
