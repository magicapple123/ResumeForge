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
  LINK_ROW_FALLBACK_HEIGHT,
  MEASURE_RETRY_LIMIT,
  computeInlineMenuPlacement,
  nextMeasureAttempt,
  readMenuSize,
  resolveMenuPlacement,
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

  it("R7：0 尺寸测量一律无效（返回 null），不当作 menuSize", () => {
    const zero = document.createElement("div");
    vi.spyOn(zero, "getBoundingClientRect").mockReturnValue({
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    expect(readMenuSize(zero)).toBeNull();

    const zeroWidth = document.createElement("div");
    Object.defineProperty(zeroWidth, "offsetWidth", { value: 0 });
    Object.defineProperty(zeroWidth, "offsetHeight", { value: 120 });
    expect(readMenuSize(zeroWidth)).toBeNull();

    const zeroHeight = document.createElement("div");
    Object.defineProperty(zeroHeight, "offsetWidth", { value: 120 });
    Object.defineProperty(zeroHeight, "offsetHeight", { value: 0 });
    expect(readMenuSize(zeroHeight)).toBeNull();
  });

  it("列表被限高滚动时补回自然高度（外壳 offsetHeight 只剩可视高）", () => {
    const popup = document.createElement("div");
    Object.defineProperty(popup, "offsetWidth", { value: 220 });
    Object.defineProperty(popup, "offsetHeight", { value: 200 });
    const list = document.createElement("ul");
    list.className = "ant-dropdown-menu";
    Object.defineProperty(list, "clientHeight", { value: 158 });
    Object.defineProperty(list, "scrollHeight", { value: 300 });
    popup.append(list);
    // 外壳 200 = 列表可视 158 + 链接行 42；自然高 = 300 + 42 = 342。
    expect(readMenuSize(popup)).toEqual({ width: 220, height: 342 });
  });
});

describe("resolveMenuPlacement · R7 零尺寸守卫", () => {
  it("menuSize 为 null / 0×0 时不置 placed，限高也不写 0px", () => {
    const anchor = { x: 100, y: 200, hostLeft: 0, hostTop: 0 };
    for (const size of [null, { width: 0, height: 0 }, { width: 220, height: 0 }]) {
      const resolved = resolveMenuPlacement(anchor, VIEWPORT, size);
      expect(resolved.placed).toBe(false);
      expect(resolved.placement).not.toBeNull();
      expect(resolved.placement?.maxHeight).toBeGreaterThan(0);
    }
  });

  it("有效尺寸才 placed（宽高都 > 0）", () => {
    const resolved = resolveMenuPlacement({ x: 100, y: 200, hostLeft: 0, hostTop: 0 }, VIEWPORT, {
      width: 220,
      height: 300,
    });
    expect(resolved.placed).toBe(true);
    expect(resolved.placement?.maxHeight).toBe(300);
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

describe("computeInlineMenuPlacement · linkMode 链接行从预算扣除（ISSUE-002）", () => {
  /** linkMode：列表自然高 300 + 链接行 42 = 外壳自然高 342。 */
  const LIST_HEIGHT = 300;
  const LINK_ROW = LINK_ROW_FALLBACK_HEIGHT;
  const NATURAL = { width: 220, height: LIST_HEIGHT + LINK_ROW };

  function expectInside(p: ReturnType<typeof computeInlineMenuPlacement>, vh: number) {
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + p.outerHeight).toBeLessThanOrEqual(vh - 8);
    expect(p.outerHeight).toBe(p.maxHeight + LINK_ROW);
  }

  it("极矮视口 360 / 光标 y=200：放下方也不把外壳顶出视口（旧实现底边越界 42px）", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(100, 200),
      { width: 1200, height: 360 },
      NATURAL,
      {
        linkRowHeight: LINK_ROW,
      },
    );
    expectInside(p, 360);
    const available = 360 - 8 - p.top;
    expect(p.maxHeight).toBe(available - LINK_ROW);
    expect(p.maxHeight).toBe(300);
  });

  it("极矮视口 320 / 光标 y=200：列表被压到 available − 42", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(100, 200),
      { width: 1200, height: 320 },
      NATURAL,
      {
        linkRowHeight: LINK_ROW,
      },
    );
    expectInside(p, 320);
    expect(p.maxHeight).toBe(320 - 8 - p.top - LINK_ROW);
    expect(p.maxHeight).toBe(262);
  });

  it("视口 320 / 光标 y=120：限制的是列表，链接行始终保留在预算内", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(100, 120),
      { width: 1200, height: 320 },
      NATURAL,
      {
        linkRowHeight: LINK_ROW,
      },
    );
    expectInside(p, 320);
    expect(p.maxHeight).toBe(320 - 8 - p.top - LINK_ROW);
  });

  it("上翻分支（光标 y=356 / 视口 360）：按实际外壳高度重算 top，底边贴光标 − 4", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(100, 356),
      { width: 1200, height: 360 },
      NATURAL,
      {
        linkRowHeight: LINK_ROW,
      },
    );
    expect(p.side).toBe("above");
    expectInside(p, 360);
    expect(p.top).toBe(356 - 4 - p.outerHeight);
    expect(p.maxHeight).toBe(300);
  });

  it("上翻分支叠加视口上限与 chrome：列表再扣 chrome，外壳仍在视口内", () => {
    const p = computeInlineMenuPlacement(
      anchorPoint(100, 356),
      { width: 1200, height: 320 },
      NATURAL,
      {
        linkRowHeight: LINK_ROW,
        chromeHeight: 6,
      },
    );
    expect(p.side).toBe("above");
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + p.outerHeight).toBeLessThanOrEqual(320 - 8);
    expect(p.outerHeight).toBe(p.maxHeight + LINK_ROW + 6);
    // 外壳可用预算 = 视口上限 320 − 16 = 304，列表 = 304 − 42 − 6 = 256。
    expect(p.maxHeight).toBe(304 - LINK_ROW - 6);
  });
});
