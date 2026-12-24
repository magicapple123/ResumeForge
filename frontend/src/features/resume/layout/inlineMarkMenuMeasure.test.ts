// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002：行内菜单测量 / 落点 / 限高纯函数测试。
 *
 * 覆盖：重试上限、offset 优先于 rect 的缩放反证、下方/上方落点、水平翻左、
 * 极窄视口夹取、上下都放不下时的限高与边距不越界。
 */
import { describe, expect, it, vi } from "vitest";
import {
  FALLBACK_MENU_SIZE,
  MEASURE_RETRY_LIMIT,
  computeInlineMenuPlacement,
  nextMeasureAttempt,
  readMenuSize,
} from "./inlineMarkMenuMeasure";

const VIEWPORT = { width: 1200, height: 800 };

function anchorPoint(x: number, y: number) {
  return { top: y, left: x, right: x, bottom: y, width: 0, height: 0 };
}

describe("nextMeasureAttempt", () => {
  it("未达上限继续重试", () => {
    expect(nextMeasureAttempt(MEASURE_RETRY_LIMIT - 1)).toEqual({ kind: "retry" });
  });
  it("达到上限退回兜底尺寸", () => {
    expect(nextMeasureAttempt(MEASURE_RETRY_LIMIT)).toEqual({
      kind: "fallback",
      size: FALLBACK_MENU_SIZE,
    });
  });
});

describe("readMenuSize", () => {
  it("优先 offset 尺寸（rect 被 transform/zoom 缩放时不误判）", () => {
    const el = document.createElement("div");
    Object.defineProperty(el, "offsetWidth", { value: 220 });
    Object.defineProperty(el, "offsetHeight", { value: 290 });
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
      top: 0,
      left: 0,
      right: 220,
      bottom: 60,
      width: 220,
      height: 60,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    expect(readMenuSize(el)).toEqual({ width: 220, height: 290 });
  });
  it("offset 为 0 时退回 rect（未渲染环境）", () => {
    const el = document.createElement("div");
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
      top: 0,
      left: 0,
      right: 180,
      bottom: 220,
      width: 180,
      height: 220,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    expect(readMenuSize(el)).toEqual({ width: 180, height: 220 });
  });
});

describe("computeInlineMenuPlacement", () => {
  it("下方放得下：左上角贴光标 + 4px 间距，限高取菜单自身高度", () => {
    const p = computeInlineMenuPlacement(anchorPoint(100, 300), VIEWPORT, {
      width: 220,
      height: 290,
    });
    expect(p).toMatchObject({ top: 304, left: 100, side: "below", maxHeight: 290 });
  });

  it("下方放不下：翻到上方，底边贴光标 - 4px，不越上边界", () => {
    const p = computeInlineMenuPlacement(anchorPoint(100, 700), VIEWPORT, {
      width: 220,
      height: 290,
    });
    expect(p.side).toBe("above");
    expect(p.top + 290).toBe(696);
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.maxHeight).toBe(290);
  });

  it("右侧贴边：向左翻到光标左侧，仍夹进视口", () => {
    const p = computeInlineMenuPlacement(anchorPoint(1150, 100), VIEWPORT, {
      width: 220,
      height: 290,
    });
    expect(p.left).toBe(1150 - 4 - 220);
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.left + 220).toBeLessThanOrEqual(1200 - 8);
  });

  it("极窄视口（320）：菜单宽度大于可用宽度时左缘夹到边，不出现负坐标", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(0, 100),
      { width: 320, height: 600 },
      { width: 220, height: 290 },
    );
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.left + 220).toBeLessThanOrEqual(320 - 8);
  });

  it("上下都放不下：留在下方并把限高压到剩余可用高度", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(100, 150),
      { width: 800, height: 300 },
      { width: 220, height: 290 },
    );
    expect(p.side).toBe("below");
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(300 - 8);
    expect(p.maxHeight).toBeLessThan(290);
  });
});
