// SPDX-License-Identifier: Apache-2.0
/**
 * 智能排版的规则优先级、复核池顺序、取消/时间预算与单轮流程的纯函数/异步守卫。
 */
import { describe, expect, it, vi } from "vitest";
import type { ResumeFillCandidate, ResumeLayout } from "../../../../types";
import { decideSmartLayout, measureFill, type MeasuredFillCandidate } from "./smartLayoutPlan";
import { chooseVerifiedCandidate, createVerifyContext } from "./smartLayoutServerVerify";
import { buildVerifyPool, runSmartLayoutPlan } from "./smartLayoutRunner";
import type { LayoutMeasure } from "../../../../utils/resumeLayoutMeasure";

const THRESHOLDS = { sparse: 0.82, dense: 0.96, min_acceptable: 0.7 };
const PAGE = 2000;

function measured(
  key: string,
  fill: number,
  direction: "tighten" | "expand" = "tighten",
  tier: "regular" | "extreme" = "regular",
  extra: Partial<ResumeFillCandidate> = {},
): MeasuredFillCandidate {
  const candidate: ResumeFillCandidate = {
    key,
    label: key,
    direction,
    tier,
    css: `/* ${key} */`,
    config: { page_padding: 10, section_gap: 1, line_height: 1.4, font_scale_adjust: 0.88 },
    changes: [],
    ...extra,
  };
  return { ...candidate, ...measureFill(PAGE * fill, PAGE, 1) };
}

describe("decideSmartLayout 阈值与极限优先级", () => {
  it("0.70~0.82 可接受带仍尝试放大，不误报 already-healthy；0.82 才视为健康带起点", () => {
    for (const fill of [0.7, 0.75, 0.819]) {
      const expanded = measured("e-fit", 0.88, "expand");
      const decision = decideSmartLayout({
        current: { fits: true, pagesNeeded: 1, lastFill: fill },
        tighten: [],
        extreme: [],
        expand: [expanded],
        thresholds: THRESHOLDS,
        pageLimit: 1,
        extremeAvailable: false,
        extremeTried: false,
      });
      expect(decision.kind, `lastFill=${fill} 应尝试放大`).toBe("apply");
      if (decision.kind === "apply") expect(decision.candidate.key).toBe("e-fit");
    }
    const atSparse = decideSmartLayout({
      current: { fits: true, pagesNeeded: 1, lastFill: 0.82 },
      tighten: [],
      extreme: [],
      expand: [],
      thresholds: THRESHOLDS,
      pageLimit: 1,
      extremeAvailable: false,
      extremeTried: false,
    });
    expect(atSparse.kind).toBe("already-healthy");
  });

  it("extremeTried=true 时即使常规档里有 fits 候选，也绝不选常规地板、只从极限池选", () => {
    const regularFits = measured("regular-last", 0.92, "tighten", "regular");
    const extremeFits = measured("extreme-mid", 0.9, "tighten", "extreme", {
      config: { font_scale_adjust: 0.5 },
    });
    const decision = decideSmartLayout({
      current: { fits: false, pagesNeeded: 2, lastFill: 0.3 },
      tighten: [regularFits],
      expand: [],
      extreme: [extremeFits, measured("extreme-last", 1.05, "tighten", "extreme")],
      thresholds: THRESHOLDS,
      pageLimit: 1,
      extremeAvailable: true,
      extremeTried: true,
    });
    expect(decision.kind).toBe("apply");
    if (decision.kind === "apply") {
      expect(decision.candidate.tier).toBe("extreme");
      expect(decision.candidate.key).toBe("extreme-mid");
    }
  });
});

describe("buildVerifyPool 常规优先于极限", () => {
  const t1 = measured("t1", 0.9);
  const t2 = measured("t2", 0.86);
  const x1 = measured("x1", 0.91, "tighten", "extreme");
  const x2 = measured("x2", 0.7, "tighten", "extreme");

  it("extreme 模式下补位顺序仍是常规档在前、极限档在后，回退取最紧极限档", () => {
    const pool = buildVerifyPool(
      x1,
      { tighten: [t1, t2], extreme: [x1, x2], expand: [] },
      "extreme",
      THRESHOLDS,
    );
    expect(pool.others.map((item) => item.key)).toEqual(["t1", "t2", "x2"]);
    expect(pool.fallbackCandidate?.key).toBe("x2");
  });

  it("normal 模式绝不把极限档放进补位池或回退档", () => {
    const pool = buildVerifyPool(
      t1,
      { tighten: [t1, t2], extreme: [x1, x2], expand: [] },
      "normal",
      THRESHOLDS,
    );
    expect(pool.others.map((item) => item.key)).toEqual(["t2"]);
    expect(pool.fallbackCandidate?.key).toBe("t2");
  });
});

describe("chooseVerifiedCandidate 取消与时间预算", () => {
  const a = measured("a", 0.99);
  const b = measured("b", 0.92);

  it("复核途中 signal 中止：立刻停发后续请求并返回 cancelled", async () => {
    const controller = new AbortController();
    const verify = vi.fn(async (_config, signal?: AbortSignal) => {
      controller.abort();
      expect(signal).toBe(controller.signal);
      return 2;
    });
    const result = await chooseVerifiedCandidate({
      primary: a,
      others: [b],
      fallbackCandidate: b,
      pageLimit: 1,
      baseConfig: {},
      ctx: createVerifyContext(verify),
      signal: controller.signal,
    });
    expect(result.cancelled).toBe(true);
    expect(result.candidate).toBeNull();
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it("runId 失效（shouldContinue=false）时下一轮循环与回退复核都不再发请求", async () => {
    let alive = true;
    const verify = vi.fn(async () => {
      alive = false;
      return 2;
    });
    const result = await chooseVerifiedCandidate({
      primary: a,
      others: [b],
      fallbackCandidate: b,
      pageLimit: 1,
      baseConfig: {},
      ctx: createVerifyContext(verify),
      shouldContinue: () => alive,
    });
    expect(result).toMatchObject({ cancelled: true, candidate: null });
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it("超过预算 budgetMs 后停止发新的候选复核请求", async () => {
    let clock = 100;
    const verify = vi.fn(async () => {
      clock += 500;
      return 2;
    });
    const result = await chooseVerifiedCandidate({
      primary: a,
      others: [b],
      fallbackCandidate: b,
      pageLimit: 1,
      baseConfig: {},
      ctx: createVerifyContext(verify),
      budgetMs: 600,
      now: () => clock,
    });
    // 第 1 次在 t=0 发出（t 变 500），第 2 次在 500<=600 发出（t 变 1000），随后超预算停止循环。
    expect(verify.mock.calls.length).toBeLessThanOrEqual(3);
    expect(result.cancelled).toBeUndefined();
  });
});

describe("runSmartLayoutPlan 集成行为", () => {
  const layout: ResumeLayout = {
    template: "minimal",
    format_name: "standard",
    font_scale: "standard",
    page_limit: 1,
    format_config: { section_gap: 1.2 },
  };
  const currentMeasure: LayoutMeasure = { usedHeight: 2800, pageContentHeight: PAGE, pageLimit: 1 };

  function baseArgs(overrides: Partial<Parameters<typeof runSmartLayoutPlan>[0]> = {}) {
    const defaultPlan = {
      candidates: [],
      thresholds: THRESHOLDS,
      extreme_available: false,
      extreme_effect: null,
      exhausted: false,
    };
    const controller = new AbortController();
    return {
      mode: "normal" as const,
      layout,
      plan: defaultPlan,
      pageLimit: 1,
      currentMeasure,
      measureWithProbe: vi.fn(() => ({ usedHeight: 1, pageContentHeight: PAGE, pageLimit: 1 })),
      aiPick: false,
      requestPick: vi.fn(async () => ({ choice: "x", reason: "" })),
      signal: controller.signal,
      isCurrent: () => true,
      ...overrides,
    };
  }

  it("extreme 模式只对极限候选跑探针，绝不因为常规候选 fits 就退回常规档", async () => {
    const regular = candWith("regular-fit", "tighten", "regular");
    const extreme = candWith("extreme-fit", "tighten", "extreme", {
      font_scale_adjust: 0.4,
    });
    const measureWithProbe = vi.fn((css: string) =>
      css.includes("regular")
        ? { usedHeight: 1800, pageContentHeight: PAGE, pageLimit: 1 }
        : { usedHeight: 1850, pageContentHeight: PAGE, pageLimit: 1 },
    );
    const outcome = await runSmartLayoutPlan(
      baseArgs({
        mode: "extreme",
        plan: {
          candidates: [regular, extreme],
          thresholds: THRESHOLDS,
          extreme_available: true,
          extreme_effect: null,
          exhausted: false,
        },
        measureWithProbe,
      }),
    );
    expect(measureWithProbe.mock.calls.map(([css]) => css)).toEqual([extreme.css]);
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.candidate.key).toBe("extreme-fit");
      expect(outcome.candidate.tier).toBe("extreme");
    }
  });

  it("未勾 AI 时即使服务端复核换档，aiFallback 仍为 false（不误报 AI 没选出结果）", async () => {
    const t1 = candWith("regular-1", "tighten", "regular", { section_gap: 1.1 });
    const t2 = candWith("regular-2", "tighten", "regular", { section_gap: 0.9 });
    // 让探针在 t1 上量到 0.99*PAGE（fits 但偏满）、t2 量到 0.9*PAGE
    const measureWithProbe = vi.fn((css: string) => ({
      usedHeight: css === t1.css ? PAGE * 0.99 : PAGE * 0.9,
      pageContentHeight: PAGE,
      pageLimit: 1,
    }));
    const verifyPages = vi.fn(async (config) => (config.section_gap === 1.1 ? 2 : 1));
    const outcome = await runSmartLayoutPlan(
      baseArgs({
        plan: {
          candidates: [t1, t2],
          thresholds: THRESHOLDS,
          extreme_available: true,
          extreme_effect: null,
          exhausted: false,
        },
        measureWithProbe,
        verifyPages,
      }),
    );
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.candidate.key).toBe("regular-2");
      expect(outcome.aiFallback).toBe(false);
    }
  });

  it("勾了 AI 且 AI 请求失败时 aiFallback=true 并回落规则首选", async () => {
    const t1 = candWith("regular-1", "tighten", "regular");
    const t2 = candWith("regular-2", "tighten", "regular", { section_gap: 0.9 });
    const measureWithProbe = vi.fn((css: string) => ({
      usedHeight: css === t1.css ? PAGE * 0.95 : PAGE * 0.9,
      pageContentHeight: PAGE,
      pageLimit: 1,
    }));
    const requestPick = vi.fn(async () => {
      throw new Error("model offline");
    });
    const outcome = await runSmartLayoutPlan(
      baseArgs({
        aiPick: true,
        requestPick,
        plan: {
          candidates: [t1, t2],
          thresholds: THRESHOLDS,
          extreme_available: true,
          extreme_effect: null,
          exhausted: false,
        },
        measureWithProbe,
      }),
    );
    expect(requestPick).toHaveBeenCalledTimes(1);
    expect(outcome.kind).toBe("apply");
    if (outcome.kind === "apply") {
      expect(outcome.candidate.key).toBe("regular-1");
      expect(outcome.aiFallback).toBe(true);
    }
  });
});

function candWith(
  key: string,
  direction: "tighten" | "expand",
  tier: "regular" | "extreme",
  config: Record<string, number> = {},
): ResumeFillCandidate {
  return {
    key,
    label: key,
    direction,
    tier,
    css: `/* ${key}-${direction}-${tier} */`,
    config: {
      page_padding: 12,
      section_gap: 1.0,
      line_height: 1.4,
      font_scale_adjust: 0.88,
      ...config,
    },
    changes: [],
  };
}
