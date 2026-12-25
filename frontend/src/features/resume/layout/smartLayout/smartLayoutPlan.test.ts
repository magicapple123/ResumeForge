// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」纯函数：实测高度怎么判、三档填充带边界、收紧/放大怎么选、版式怎么合并。
 *
 * 阈值一律从传入的 thresholds 读（后端响应下发），所以这里故意用两组不同阈值各测一遍。
 */
import { describe, expect, it } from "vitest";
import type { ResumeFillCandidate, ResumeFillThresholds } from "../../../../types";
import {
  FITS_TOLERANCE_PX,
  bandOf,
  decideSmartLayout,
  effectText,
  feasibleForPick,
  measureFill,
  mergeFillConfig,
  pickExpand,
  pickTighten,
  tidyNumber,
  toPickCandidate,
  withMeasurements,
} from "./smartLayoutPlan";
import type { MeasuredFillCandidate } from "./smartLayoutPlan";

const THRESHOLDS: ResumeFillThresholds = { sparse: 0.82, dense: 0.96, min_acceptable: 0.7 };
const PAGE = 2600;

function candidate(
  key: string,
  direction: "tighten" | "expand" = "tighten",
  tier: "regular" | "extreme" = "regular",
): ResumeFillCandidate {
  return {
    key,
    label: key,
    direction,
    tier,
    config: { page_padding: 12, section_gap: 1, line_height: 1.5, font_scale_adjust: 1 },
    css: `/* ${key} */`,
    changes: [],
  };
}

function measured(
  usedHeight: number,
  limit: number,
  key: string,
  direction: "tighten" | "expand" = "tighten",
  tier: "regular" | "extreme" = "regular",
): MeasuredFillCandidate {
  const outcome = measureFill(usedHeight, PAGE, limit);
  return { ...candidate(key, direction, tier), ...outcome };
}

// ===== measureFill =====

describe("measureFill", () => {
  it("accepts overflow inside the 0.5px tolerance and rejects just beyond it", () => {
    const atEdge = measureFill(PAGE * 2 + FITS_TOLERANCE_PX, PAGE, 2);
    expect(atEdge.fits).toBe(true);
    expect(atEdge.pagesNeeded).toBe(2);
    const beyond = measureFill(PAGE * 2 + FITS_TOLERANCE_PX + 0.1, PAGE, 2);
    expect(beyond.fits).toBe(false);
    expect(beyond.pagesNeeded).toBe(3);
  });

  it("rounds pagesNeeded at exact page boundaries", () => {
    expect(measureFill(0, PAGE, 1).pagesNeeded).toBe(1);
    expect(measureFill(1, PAGE, 1).pagesNeeded).toBe(1);
    expect(measureFill(PAGE - 0.1, PAGE, 1)).toMatchObject({ pagesNeeded: 1, fits: true });
    expect(measureFill(PAGE + 0.3, PAGE, 1)).toMatchObject({ pagesNeeded: 1, fits: true });
    expect(measureFill(PAGE * 1.2, PAGE, 1).pagesNeeded).toBe(2);
    expect(measureFill(PAGE * 2, PAGE, 2).pagesNeeded).toBe(2);
    expect(measureFill(PAGE * 2.01, PAGE, 2)).toMatchObject({ pagesNeeded: 3, fits: false });
  });

  it("computes the last-page fill from used height over page content height", () => {
    expect(measureFill(PAGE * 0.92, PAGE, 1).lastFill).toBeCloseTo(0.92, 5);
    const twoPages = measureFill(PAGE * 1.5, PAGE, 2);
    expect(twoPages.pagesNeeded).toBe(2);
    expect(twoPages.lastFill).toBeCloseTo(0.5, 5);
    const fourPages = measureFill(PAGE * 3.2, PAGE, 4);
    expect(fourPages.pagesNeeded).toBe(4);
    expect(fourPages.lastFill).toBeCloseTo(0.2, 5);
    expect(fourPages.fits).toBe(true);
  });

  it("clamps the fill ratio into 0..1 and refuses to divide by zero", () => {
    expect(measureFill(PAGE * 2.5, PAGE, 2).lastFill).toBeCloseTo(0.5, 5);
    expect(measureFill(PAGE, PAGE * 0, 1).fits).toBe(false);
    expect(measureFill(Number.NaN, PAGE, 1).fits).toBe(false);
  });
});

// ===== bandOf =====

describe("bandOf", () => {
  it("classifies boundaries against the thresholds from the response", () => {
    expect(bandOf(0.69, THRESHOLDS)).toBe("sparse");
    expect(bandOf(0.7, THRESHOLDS)).toBe("acceptable");
    expect(bandOf(0.819, THRESHOLDS)).toBe("acceptable");
    expect(bandOf(0.82, THRESHOLDS)).toBe("health");
    expect(bandOf(0.96, THRESHOLDS)).toBe("health");
    // P2-N1：超过 dense 0.96 上界不属健康带（留安全边距，不把 99%~100% 临界满当健康优选）
    expect(bandOf(0.97, THRESHOLDS)).not.toBe("health");
    expect(bandOf(1, THRESHOLDS)).not.toBe("health");
  });

  it("does not hardcode 0.82 / 0.70 — a different threshold set shifts every boundary", () => {
    const custom: ResumeFillThresholds = { sparse: 0.5, dense: 0.6, min_acceptable: 0.3 };
    expect(bandOf(0.29, custom)).toBe("sparse");
    expect(bandOf(0.3, custom)).toBe("acceptable");
    expect(bandOf(0.5, custom)).toBe("health");
    expect(bandOf(0.6, custom)).toBe("health");
    expect(bandOf(0.69, custom)).not.toBe("health");
  });
});

// ===== 收紧选择 =====

describe("pickTighten", () => {
  it("prefers the least-tightened candidate whose last page lands in the healthy band", () => {
    const list = [
      measured(PAGE * 1.25, 1, "t0"), // 不放
      measured(PAGE * 1.0, 1, "t1"), // lastFill 1.0 超出 dense 0.96，不再算 health 优选
      measured(PAGE * 0.95, 1, "t2"), // 0.95 ∈ [0.82, 0.96] health 带内且最饱满 → 选它
      measured(PAGE * 0.85, 1, "t3"), // 0.85 → health
    ];
    const choice = pickTighten(list, THRESHOLDS);
    expect(choice?.key).toBe("t2");
  });

  it("skips a fitting candidate that is too sparse and takes the fullest in-band one", () => {
    const list = [
      measured(PAGE * 1.1, 1, "overflow"),
      measured(PAGE * 0.93, 1, "full"),
      measured(PAGE * 0.75, 1, "acceptable"),
      measured(PAGE * 0.4, 1, "sparse"),
    ];
    expect(pickTighten(list, THRESHOLDS)?.key).toBe("full");
    // 只有可接受带可选时也不放弃（如实提示「已尽量铺满」）。
    expect(pickTighten(list.slice(2, 3), THRESHOLDS)?.key).toBe("acceptable");
  });

  it("falls back to the fullest fitting candidate when none lands in the band", () => {
    const list = [
      measured(PAGE * 1.2, 1, "overflow"),
      measured(PAGE * 0.9, 1, "best-fit"),
      measured(PAGE * 0.5, 1, "worse"),
    ];
    // 0.9 在健康带；把它的高度换成带外：0.965 仍 health，换 0.995 也 health——用可接受带外
    // 的场景：只有 0.69 与 0.4 两档放得下。
    const outOfBand = [measured(PAGE * 0.69, 1, "a"), measured(PAGE * 0.4, 1, "b")];
    expect(pickTighten(outOfBand, THRESHOLDS)?.key).toBe("a");
    expect(pickTighten(list, THRESHOLDS)?.key).toBe("best-fit");
  });

  it("returns null when no candidate fits within the page limit", () => {
    const list = [measured(PAGE * 1.3, 1, "a"), measured(PAGE * 1.1, 1, "b")];
    expect(pickTighten(list, THRESHOLDS)).toBeNull();
  });
});

// ===== 放大选择 =====

describe("pickExpand", () => {
  it("takes the largest expansion that keeps the page limit and lands closest to the band", () => {
    const list = [
      measured(PAGE * 0.86, 1, "e1", "expand"),
      measured(PAGE * 0.9, 1, "e2", "expand"),
      measured(PAGE * 0.94, 1, "e3", "expand"),
      measured(PAGE * 1.05, 1, "overflow", "expand"),
    ];
    // e2 / e3 都在健康带内：取更靠后（放大更多）的 e3；越页的 overflow 永不入选。
    expect(pickExpand(list, THRESHOLDS)?.key).toBe("e3");
  });

  it("prefers a candidate inside the band over one closer to 1.0 but above dense", () => {
    const list = [
      measured(PAGE * 0.99, 1, "too-full", "expand"), // > dense：距离 0.03
      measured(PAGE * 0.9, 1, "in-band", "expand"), // 距离 0
    ];
    expect(pickExpand(list, THRESHOLDS)?.key).toBe("in-band");
  });

  it("picks the fullest expansion when everything stays below the band", () => {
    const list = [
      measured(PAGE * 0.6, 1, "small", "expand"),
      measured(PAGE * 0.74, 1, "big", "expand"),
    ];
    expect(pickExpand(list, THRESHOLDS)?.key).toBe("big");
  });

  it("returns null when every expansion overflows", () => {
    expect(pickExpand([measured(PAGE * 1.02, 1, "x", "expand")], THRESHOLDS)).toBeNull();
  });
});

// ===== decideSmartLayout =====

describe("decideSmartLayout", () => {
  const base = {
    thresholds: THRESHOLDS,
    pageLimit: 1,
    extremeAvailable: true,
    extremeTried: false,
  };

  it("leaves a healthy layout alone", () => {
    const decision = decideSmartLayout({
      ...base,
      current: { fits: true, pagesNeeded: 1, lastFill: 0.9 },
      tighten: [],
      extreme: [],
      expand: [],
    });
    expect(decision).toEqual({ kind: "already-healthy", fill: 0.9 });
  });

  it("applies the chosen regular tighten candidate while overflow", () => {
    const chosen = measured(PAGE * 0.92, 1, "t1");
    const decision = decideSmartLayout({
      ...base,
      current: { fits: false, pagesNeeded: 2, lastFill: 0.3 },
      tighten: [chosen],
      extreme: [],
      expand: [],
    });
    expect(decision).toEqual({ kind: "apply", candidate: chosen, band: "health" });
  });

  it("asks for extreme confirmation when regular tightening cannot fit but extreme exists", () => {
    const decision = decideSmartLayout({
      ...base,
      current: { fits: false, pagesNeeded: 2, lastFill: 0.3 },
      tighten: [measured(PAGE * 1.2, 1, "t1"), measured(PAGE * 1.05, 1, "t2")],
      extreme: [],
      expand: [],
    });
    expect(decision).toEqual({ kind: "need-extreme", missingPages: 1 });
  });

  it("reports exhausted-overflow with the tightest candidate when extreme was tried and still fails", () => {
    const tightest = measured(PAGE * 1.4, 1, "x-last", "tighten", "extreme");
    const decision = decideSmartLayout({
      ...base,
      extremeTried: true,
      current: { fits: false, pagesNeeded: 2, lastFill: 0.3 },
      tighten: [measured(PAGE * 1.6, 1, "t1")],
      extreme: [measured(PAGE * 1.7, 1, "x1", "tighten", "extreme"), tightest],
      expand: [],
    });
    expect(decision).toEqual({
      kind: "exhausted-overflow",
      candidate: tightest,
      overPages: 1,
      extreme: true,
    });
  });

  it("applies an extreme candidate once it fits after confirmation", () => {
    const fits = measured(PAGE * 0.9, 1, "x-fit", "tighten", "extreme");
    const decision = decideSmartLayout({
      ...base,
      extremeTried: true,
      current: { fits: false, pagesNeeded: 2, lastFill: 0.3 },
      tighten: [measured(PAGE * 1.2, 1, "t1")],
      extreme: [fits],
      expand: [],
    });
    expect(decision).toMatchObject({ kind: "apply", band: "health" });
    expect(decision.kind === "apply" && decision.candidate.key).toBe("x-fit");
  });

  it("reports exhausted-overflow without extreme when the backend offers no extreme tier", () => {
    const tightest = measured(PAGE * 1.1, 1, "t2");
    const decision = decideSmartLayout({
      ...base,
      extremeAvailable: false,
      current: { fits: false, pagesNeeded: 2, lastFill: 0.3 },
      tighten: [measured(PAGE * 1.3, 1, "t1"), tightest],
      extreme: [],
      expand: [],
    });
    expect(decision).toEqual({
      kind: "exhausted-overflow",
      candidate: tightest,
      overPages: 1,
      extreme: false,
    });
  });

  it("expands a sparse last page within the same page limit", () => {
    const expanded = measured(PAGE * 0.93, 1, "e2", "expand");
    const decision = decideSmartLayout({
      ...base,
      current: { fits: true, pagesNeeded: 1, lastFill: 0.55 },
      tighten: [],
      extreme: [],
      expand: [
        measured(PAGE * 0.88, 1, "e1", "expand"),
        expanded,
        measured(PAGE * 1.01, 1, "e3", "expand"),
      ],
    });
    expect(decision).toEqual({ kind: "apply", candidate: expanded, band: "health" });
  });

  it("reports expand-not-possible (nothing applied) when every expansion rung overflows", () => {
    const decision = decideSmartLayout({
      ...base,
      current: { fits: true, pagesNeeded: 1, lastFill: 0.81 },
      tighten: [],
      extreme: [],
      // 放大档全都越页：草稿根本没改，绝不能报「放大到上限仍只占 81%」。
      expand: [measured(PAGE * 1.02, 1, "e1", "expand")],
    });
    expect(decision).toEqual({ kind: "expand-not-possible" });
  });

  it("handles a 4-page long CV without forcing it to the limit boundary", () => {
    // 当前 3.2 页（limit 4）：不超页但末页只占 20% → 往大放，但只选仍 ≤ 4 页的档。
    const safe = measured(PAGE * 3.86, 4, "e-safe", "expand");
    const unsafe = measured(PAGE * 4.3, 4, "e-unsafe", "expand");
    const decision = decideSmartLayout({
      current: { fits: true, pagesNeeded: 4, lastFill: 0.2 },
      tighten: [],
      extreme: [],
      expand: [measured(PAGE * 3.5, 4, "e-small", "expand"), safe, unsafe],
      thresholds: THRESHOLDS,
      pageLimit: 4,
      extremeAvailable: false,
      extremeTried: false,
    });
    expect(decision.kind).toBe("apply");
    if (decision.kind === "apply") {
      expect(decision.candidate.key).toBe("e-safe");
      expect(decision.candidate.pagesNeeded).toBe(4);
      expect(decision.candidate.pagesNeeded).toBeLessThanOrEqual(4);
    }
  });
});

// ===== 合并 / AI 摘要 / 数值 =====

describe("mergeFillConfig", () => {
  it("flattens per-side padding keys and lets the candidate knobs win", () => {
    const merged = mergeFillConfig(
      {
        page_padding_top: 8,
        page_padding_right: 12,
        page_padding_bottom: 10,
        page_padding_left: 14,
        photo_scale: 0.9,
        accent: "#123456",
        section_order: ["skills", "experience"],
        section_gap: 1.5,
      },
      { page_padding: 12, section_gap: 0.8, line_height: 1.4, font_scale_adjust: 0.9 },
    );
    expect(merged).toEqual({
      photo_scale: 0.9,
      accent: "#123456",
      section_order: ["skills", "experience"],
      page_padding: 12,
      section_gap: 0.8,
      line_height: 1.4,
      font_scale_adjust: 0.9,
    });
    expect(Object.keys(merged).some((key) => key.startsWith("page_padding_"))).toBe(false);
  });

  it("works when the current config is missing", () => {
    expect(mergeFillConfig(undefined, { line_height: 1.5 })).toEqual({ line_height: 1.5 });
  });
});

describe("feasibleForPick / toPickCandidate", () => {
  it("keeps only fitting, non-sparse candidates and returns at most three", () => {
    const list = [
      measured(PAGE * 1.1, 1, "overflow"),
      measured(PAGE * 0.4, 1, "sparse", "expand"),
      measured(PAGE * 0.86, 1, "ok1", "expand"),
      measured(PAGE * 0.9, 1, "ok2", "expand"),
      measured(PAGE * 0.93, 1, "ok3", "expand"),
      measured(PAGE * 0.95, 1, "ok4", "expand"),
    ];
    const pool = feasibleForPick(list, THRESHOLDS, 3);
    expect(pool).toHaveLength(3);
    expect(pool.map((item) => item.key)).toEqual(["ok4", "ok3", "ok2"]);
    expect(pool.map((item) => item.key)).not.toContain("overflow");
    expect(pool.map((item) => item.key)).not.toContain("sparse");
  });

  it("builds a numeric-only pick payload", () => {
    const item = {
      ...measured(PAGE * 0.9, 1, "ok1"),
      changes: [{ key: "section_gap" as const, before: 1.45, after: 0.95 }],
    };
    const payload = toPickCandidate(item, THRESHOLDS);
    expect(payload).toEqual({
      key: "ok1",
      label: "ok1",
      direction: "tighten",
      tier: "regular",
      changes: [{ key: "section_gap", before: 1.45, after: 0.95 }],
      pages_needed: 1,
      last_fill: 0.9,
      readability: "末页占用 90%，饱满均衡",
    });
    expect(Object.keys(payload)).not.toContain("config");
    expect(Object.keys(payload)).not.toContain("css");
  });
});

describe("numeric helpers", () => {
  it("tidies effect numbers and exposes the four values", () => {
    expect(tidyNumber(5.000000001)).toBe(5);
    expect(
      effectText({ font_px: 5.000000001, line_height: 0.9, page_padding: 0, section_gap: 0.3 }),
    ).toEqual({ fontPx: 5, lineHeight: 0.9, gap: 0.3, padding: 0 });
    expect(effectText(null)).toEqual({ fontPx: 0, lineHeight: 0, gap: 0, padding: 0 });
  });

  it("withMeasurements keeps backend order and drops unmeasured entries", () => {
    const cands = [candidate("a"), candidate("b")];
    const measuredList = withMeasurements(cands, [measureFill(PAGE, PAGE, 1), null]);
    expect(measuredList.map((item) => item.key)).toEqual(["a"]);
  });
});
