// SPDX-License-Identifier: Apache-2.0
/**
 * 011 二次返工批 2：P1-N2 游标续测（前 3 浏览器 fits 被 PDF 否决后继续试第 4 档）
 * 与完整阶梯末档 fallback（绝不取截断 measured 的第 3 档走缓存失败值）。
 */
import { describe, expect, it, vi } from "vitest";
import type { ResumeFillCandidate, ResumeLayout } from "../../../../types";
import { runSmartLayoutPlan } from "./smartLayoutRunner";

const T = { sparse: 0.82, dense: 0.96, min_acceptable: 0.7 };
const PAGE = 2000;

function cand(
  key: string,
  adjust: number,
  _fill: number,
  tier: "regular" | "extreme" = "regular",
): ResumeFillCandidate {
  return {
    key,
    label: key,
    direction: "tighten",
    tier,
    css: `/* css-${key} */`,
    config: { font_scale_adjust: adjust, line_height: 1.4, section_gap: 1, page_padding: 12 },
    changes: [],
  };
}

const layout: ResumeLayout = {
  template: "minimal",
  format_name: "standard",
  font_scale: "standard",
  page_limit: 1,
  language: "zh-CN",
  format_config: { font_scale_adjust: 1 },
};

describe("P1-N2 游标续测与完整阶梯末档 fallback", () => {
  it("常规模式：前 3 浏览器 fits 被 PDF 判 2 页、第 4 档 PDF 为 1 页 → 选中第 4 档", async () => {
    const list = [
      cand("r1", 0.95, 0.95),
      cand("r2", 0.94, 0.93),
      cand("r3", 0.93, 0.9),
      cand("r4", 0.92, 0.88),
      cand("r5", 0.91, 0.86),
    ];
    const fills: Record<string, number> = { r1: 0.95, r2: 0.93, r3: 0.9, r4: 0.88, r5: 0.86 };
    const probe = vi.fn((css: string) => {
      const key = Object.keys(fills).find((k) => css.includes(`css-${k}`))!;
      return { usedHeight: PAGE * fills[key], pageContentHeight: PAGE, pageLimit: 1 };
    });
    const verify = vi.fn(async (cfg: Record<string, unknown>) =>
      Number(cfg.font_scale_adjust) >= 0.93 ? 2 : 1,
    );
    const controller = new AbortController();
    const outcome = await runSmartLayoutPlan({
      mode: "normal",
      layout,
      plan: {
        candidates: list,
        thresholds: T,
        extreme_available: false,
        extreme_effect: null,
        exhausted: false,
      },
      pageLimit: 1,
      currentMeasure: { usedHeight: PAGE * 1.4, pageContentHeight: PAGE, pageLimit: 1 },
      measureWithProbe: probe,
      aiPick: false,
      requestPick: async () => ({ choice: "", reason: "" }),
      verifyPages: verify,
      verifyBudgetMs: 60_000,
      signal: controller.signal,
      isCurrent: () => true,
    });
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.candidate.key).toBe("r4");
      expect(outcome.verifiedServerPages).toBe(1);
      expect(outcome.expectedOverflow).toBe(false);
    }
  });

  it("极限模式：前 3 极限 fits 被 PDF 否决、第 4 极限档通过 → 选第 4 极限档而非第 3 档或常规档", async () => {
    const regulars = [cand("reg1", 0.95, 0.95, "regular")];
    const extremes = [
      cand("x1", 0.8, 0.95, "extreme"),
      cand("x2", 0.75, 0.93, "extreme"),
      cand("x3", 0.7, 0.9, "extreme"),
      cand("x4", 0.65, 0.88, "extreme"),
      cand("x5", 0.6, 0.86, "extreme"),
    ];
    const probe = vi.fn((css: string) => {
      const all = [...regulars, ...extremes];
      const found = all.find((c) => css === c.css)!;
      return {
        usedHeight:
          PAGE *
          Number(
            found.config.font_scale_adjust === 0.95
              ? 0.95
              : found.key === "x1"
                ? 0.95
                : found.key === "x2"
                  ? 0.93
                  : found.key === "x3"
                    ? 0.9
                    : found.key === "x4"
                      ? 0.88
                      : 0.86,
          ),
        pageContentHeight: PAGE,
        pageLimit: 1,
      };
    });
    const verify = vi.fn(async (cfg: Record<string, unknown>) =>
      Number(cfg.font_scale_adjust) >= 0.7 ? 2 : 1,
    );
    const controller = new AbortController();
    const outcome = await runSmartLayoutPlan({
      mode: "extreme",
      layout,
      plan: {
        candidates: [...regulars, ...extremes],
        thresholds: T,
        extreme_available: true,
        extreme_effect: null,
        exhausted: false,
      },
      pageLimit: 1,
      currentMeasure: { usedHeight: PAGE * 1.4, pageContentHeight: PAGE, pageLimit: 1 },
      measureWithProbe: probe,
      aiPick: false,
      requestPick: async () => ({ choice: "", reason: "" }),
      verifyPages: verify,
      verifyBudgetMs: 60_000,
      signal: controller.signal,
      isCurrent: () => true,
    });
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.candidate.key).toBe("x4");
      expect(outcome.candidate.tier).toBe("extreme");
    }
  });

  it("PDF 全部否决回退时取完整阶梯末档而非截断的第 3 个 fits 档，且如实标 expectedOverflow", async () => {
    const list = [
      cand("r1", 0.95, 0.95),
      cand("r2", 0.94, 0.93),
      cand("r3", 0.93, 0.9),
      cand("r4", 0.92, 0.88),
      cand("r5", 0.91, 0.86),
      cand("r6", 0.9, 0.84),
      cand("r7", 0.89, 0.82),
    ];
    const fills: Record<string, number> = {
      r1: 0.95,
      r2: 0.93,
      r3: 0.9,
      r4: 0.88,
      r5: 0.86,
      r6: 0.84,
      r7: 0.82,
    };
    const probe = vi.fn((css: string) => {
      const key = Object.keys(fills).find((k) => css.includes(`css-${k}`))!;
      return { usedHeight: PAGE * fills[key], pageContentHeight: PAGE, pageLimit: 1 };
    });
    const verify = vi.fn(async () => 2);
    const controller = new AbortController();
    const outcome = await runSmartLayoutPlan({
      mode: "normal",
      layout,
      plan: {
        candidates: list,
        thresholds: T,
        extreme_available: false,
        extreme_effect: null,
        exhausted: false,
      },
      pageLimit: 1,
      currentMeasure: { usedHeight: PAGE * 1.4, pageContentHeight: PAGE, pageLimit: 1 },
      measureWithProbe: probe,
      aiPick: false,
      requestPick: async () => ({ choice: "", reason: "" }),
      verifyPages: verify,
      verifyBudgetMs: 60_000,
      signal: controller.signal,
      isCurrent: () => true,
    });
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.candidate.key).toBe("r7"); // 完整阶梯末档，不是第 3 档 r3
      expect(outcome.expectedOverflow).toBe(true);
      expect(outcome.verifiedServerPages).toBeNull();
    }
  });

  it("预算耗尽时回退不再额外发慢 PDF 请求，直接如实报超页（不伪装验证成功）", async () => {
    const list = [
      cand("r1", 0.95, 0.95),
      cand("r2", 0.9, 0.9),
      cand("r3", 0.85, 0.85),
      cand("r4", 0.8, 0.8),
    ];
    const verify = vi.fn(async () => 2);
    let clock = 1000;
    const probe = vi.fn(() => ({ usedHeight: PAGE * 0.9, pageContentHeight: PAGE, pageLimit: 1 }));
    const controller = new AbortController();
    const outcome = await runSmartLayoutPlan({
      mode: "normal",
      layout,
      plan: {
        candidates: list,
        thresholds: T,
        extreme_available: false,
        extreme_effect: null,
        exhausted: false,
      },
      pageLimit: 1,
      currentMeasure: { usedHeight: PAGE * 1.4, pageContentHeight: PAGE, pageLimit: 1 },
      measureWithProbe: probe,
      aiPick: false,
      requestPick: async () => ({ choice: "", reason: "" }),
      verifyPages: verify,
      verifyBudgetMs: 500,
      signal: controller.signal,
      isCurrent: () => true,
      now: () => {
        clock += 300;
        return clock;
      },
    });
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.expectedOverflow).toBe(true);
      expect(outcome.verifiedServerPages).toBeNull();
    }
  });
});
