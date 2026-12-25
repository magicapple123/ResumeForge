// SPDX-License-Identifier: Apache-2.0
/**
 * 智能排版的纯辅助：候选偏好排序、服务端页数复核与缓存、按实际候选算效果数值。
 */
import { describe, expect, it, vi } from "vitest";
import type { ResumeFillCandidate, ResumeFormatConfig, ResumeLayout } from "../../../../types";
import { effectOfCandidate, measureFill } from "./smartLayoutPlan";
import type { MeasuredFillCandidate } from "./smartLayoutPlan";
import {
  chooseVerifiedCandidate,
  createVerifyContext,
  rankCandidatePool,
  verifyPagesCached,
} from "./smartLayoutServerVerify";

const THRESHOLDS = { sparse: 0.82, dense: 0.96, min_acceptable: 0.7 };
const PAGE = 2000;

function measured(
  key: string,
  fill: number,
  direction: "tighten" | "expand" = "tighten",
  config: ResumeFormatConfig = { page_padding: 10, section_gap: 1, line_height: 1.4 },
): MeasuredFillCandidate {
  const candidate: ResumeFillCandidate = {
    key,
    label: key,
    direction,
    tier: "regular",
    config,
    css: `/* ${key} */`,
    changes: [],
  };
  return { ...candidate, ...measureFill(PAGE * fill, PAGE, 1) };
}

describe("rankCandidatePool", () => {
  it("tighten: health band first (fuller first), then acceptable; overflow never enters", () => {
    const list = [
      measured("over", 1.1),
      measured("ok", 0.85),
      measured("full-99", 0.99),
      measured("full-90", 0.9),
      measured("sparse", 0.5),
    ];
    // P2-N1：健康带严格 [0.82,0.96]，0.99 超 dense 不属健康带，排在健康带内 0.90 之后；sparse/越页不进池。
    expect(rankCandidatePool(list, THRESHOLDS, "tighten").map((item) => item.key)).toEqual([
      "full-90",
      "ok",
      "full-99",
    ]);
  });

  it("expand: closest to the target band first; ties prefer the later (larger) step", () => {
    // e1(0.86)/e2(0.93)/e3(0.95) 都在健康带 [0.82,0.96] 内（距离 0，并列取更满的），
    // e4(0.99) 超过 dense 0.96（距离 0.03），所以排在带内的 e1 之后。
    const list = [
      measured("e1", 0.86, "expand"),
      measured("e2", 0.93, "expand"),
      measured("e3", 0.95, "expand"),
      measured("e4", 0.99, "expand"),
    ];
    expect(rankCandidatePool(list, THRESHOLDS, "expand").map((item) => item.key)).toEqual([
      "e3",
      "e2",
      "e1",
      "e4",
    ]);
  });
});

describe("verifyPagesCached / chooseVerifiedCandidate", () => {
  it("caches per config and treats thrown/null as unavailable", async () => {
    const verify = vi.fn(async () => 2);
    const ctx = createVerifyContext(verify);
    expect(await verifyPagesCached(ctx, { section_gap: 1.2 })).toBe(2);
    expect(await verifyPagesCached(ctx, { section_gap: 1.2 })).toBe(2);
    expect(verify).toHaveBeenCalledTimes(1);
    const failing = createVerifyContext(async () => {
      throw new Error("offline");
    });
    expect(await verifyPagesCached(failing, { section_gap: 1.2 })).toBeNull();
  });

  it("falls through to the next candidate when the server rejects the primary", async () => {
    const a = measured("a", 0.99, "tighten", { section_gap: 1.2 });
    const b = measured("b", 0.9, "tighten", { section_gap: 1.0 });
    const verify = vi.fn(async (config: ResumeFormatConfig) =>
      config.section_gap === 1.2 ? 2 : 1,
    );
    const ctx = createVerifyContext(verify);
    const result = await chooseVerifiedCandidate({
      primary: a,
      others: [b],
      fallbackCandidate: b,
      pageLimit: 1,
      baseConfig: {},
      ctx,
    });
    expect(result).toMatchObject({ pages: 1, exhausted: false });
    expect(result.candidate?.key).toBe("b");
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it("keeps primary and degrades to browser measurement when the server is unavailable", async () => {
    const a = measured("a", 0.9);
    const b = measured("b", 0.9, "tighten", { section_gap: 1.0 });
    const verify = vi.fn(async () => null);
    const result = await chooseVerifiedCandidate({
      primary: a,
      others: [b],
      fallbackCandidate: b,
      pageLimit: 1,
      baseConfig: {},
      ctx: createVerifyContext(verify as never),
    });
    expect(result).toMatchObject({ pages: null, exhausted: false });
    expect(result.candidate?.key).toBe("a");
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it("falls back to the tightest candidate and reports exhausted for tighten", async () => {
    const a = measured("a", 0.99, "tighten", { section_gap: 1.2 });
    const b = measured("b", 0.9, "tighten", { section_gap: 1.0 });
    const c = measured("c", 0.86, "tighten", { section_gap: 0.9 });
    const verify = vi.fn(async () => 2);
    const result = await chooseVerifiedCandidate({
      primary: a,
      others: [b],
      fallbackCandidate: c,
      pageLimit: 1,
      baseConfig: {},
      ctx: createVerifyContext(verify),
    });
    expect(result).toMatchObject({ pages: 2, exhausted: true });
    expect(result.candidate?.key).toBe("c");
  });

  it("returns null candidate (apply nothing) when no expand step passes and there is no fallback", async () => {
    const e = measured("e", 0.93, "expand");
    const result = await chooseVerifiedCandidate({
      primary: e,
      others: [],
      fallbackCandidate: null,
      pageLimit: 1,
      baseConfig: {},
      ctx: createVerifyContext(async () => 2),
    });
    expect(result).toEqual({ candidate: null, pages: null, exhausted: true });
  });
});

describe("effectOfCandidate", () => {
  const layout = {
    template: "classic",
    format_name: "standard",
    page_limit: 1,
    font_scale: "standard",
    language: "zh-CN",
    format_config: { line_height: 1.5, section_gap: 1.2, page_padding_left: 8 },
  } as ResumeLayout;
  const floor = { font_px: 5, line_height: 0.9, page_padding: 0, section_gap: 0.3 };

  it("reports the applied candidate's real numbers (14px x 0.88 = 12.32px), not the extreme floor", () => {
    expect(
      effectOfCandidate(
        layout,
        { page_padding: 6, section_gap: 0.8, line_height: 1.4, font_scale_adjust: 0.88 },
        floor,
      ),
    ).toEqual({ font_px: 12.32, line_height: 1.4, page_padding: 6, section_gap: 0.8 });
  });

  it("fills missing knobs from the layout config / floor only when needed", () => {
    expect(effectOfCandidate(layout, { page_padding: 4 }, floor)).toEqual({
      font_px: 14,
      line_height: 1.5,
      page_padding: 4,
      section_gap: 1.2,
    });
  });
});
