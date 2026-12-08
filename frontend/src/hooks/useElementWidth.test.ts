// SPDX-License-Identifier: Apache-2.0
/**
 * `useElementWidth` 的行为守卫。
 *
 * jsdom 不求值布局：`getBoundingClientRect()` 恒为 0，setup.ts 里的 `ResizeObserver` 也是
 * 空壳（存在但从不回调）。所以这里分两种路径钉住：
 *
 * 1. **量不到**（真实 jsdom 的形态）→ 用 `fallback`；不传 `fallback` 时按
 *    `window.innerWidth - 258` 粗估；
 * 2. **量得到**（给元素换一个 `getBoundingClientRect`）→ 首帧就是这个宽度，之后靠
 *    `ResizeObserver` 回调里**重新量一次 rect** 更新——这一条是"侧栏折叠 / 窗口缩放"的唯一来源。
 *
 * 注意这里刻意**不**用 `entry.contentRect.width`：它会被取整（1100.59 → 1101），
 * 表格按整数排就会比容器宽零点几像素，浏览器判定溢出并画出一条横滚条。
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RefObject } from "react";
import { useElementWidth, VIEWPORT_CONTENT_INSET } from "./useElementWidth";

const originalResizeObserver = window.ResizeObserver;

function rectOf(width: number): DOMRect {
  return {
    width,
    height: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

/** 造一个"量得到的宿主节点"，并把 ref 指过去。 */
function hostWithWidth(width: number): RefObject<HTMLDivElement | null> {
  const node = document.createElement("div");
  node.getBoundingClientRect = () => rectOf(width);
  return { current: node };
}

/** jsdom 的形态：元素存在，但布局引擎给的宽度是 0。 */
function hostWithoutLayout(): RefObject<HTMLDivElement | null> {
  return hostWithWidth(0);
}

/**
 * 可手动触发回调的 `ResizeObserver`：setup.ts 里的空壳永远不会回调，
 * 而"容器变宽/变窄"正是本 hook 存在的理由，必须能主动驱动一次。
 */
class ManualResizeObserver {
  static instances: ManualResizeObserver[] = [];
  callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ManualResizeObserver.instances.push(this);
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function stubObservableResizeObserver(): void {
  ManualResizeObserver.instances = [];
  Object.defineProperty(window, "ResizeObserver", {
    configurable: true,
    value: ManualResizeObserver,
  });
}

afterEach(() => {
  Object.defineProperty(window, "ResizeObserver", {
    configurable: true,
    value: originalResizeObserver,
  });
});

describe("useElementWidth · 量不到宽度（jsdom / 元素被隐藏）", () => {
  it("用调用方给的 fallback", () => {
    const { result } = renderHook(() => useElementWidth(hostWithoutLayout(), 1170));
    expect(result.current).toBe(1170);
  });

  it("没给 fallback 时按视口粗估：window.innerWidth - 258", () => {
    const { result } = renderHook(() => useElementWidth(hostWithoutLayout()));
    expect(result.current).toBe(window.innerWidth - VIEWPORT_CONTENT_INSET);
  });
});

describe("useElementWidth · 量得到宽度", () => {
  it("首帧（layout 阶段）就是量到的宽度，**向下取整**", () => {
    const { result } = renderHook(() => useElementWidth(hostWithWidth(1200.6)));
    // 首帧同步：不需要等任何 effect / 观察器回调。
    // 向下取整而不是四舍五入：1200.6 → 1201 会宽出 0.4px，直接长出横滚条。
    expect(result.current).toBe(1200);
  });

  it("小数宽度永远不大于容器（横滚条的根因守卫）", () => {
    for (const width of [1100.59, 1225.6, 833.99, 1470.01]) {
      const { result } = renderHook(() => useElementWidth(hostWithWidth(width)));
      expect(result.current).toBeLessThanOrEqual(width);
      expect(Number.isInteger(result.current)).toBe(true);
    }
  });

  it("容器宽度变化时经 ResizeObserver 更新（侧栏折叠、窗口缩放）", () => {
    stubObservableResizeObserver();
    // ref 必须是**稳定**对象（组件里来自 `useRef`）：每次渲染新建一个会让 effect 重跑、
    // 观测器被反复重建，测的就不是"订阅变化"了。
    const ref = hostWithWidth(834);
    const { result } = renderHook(() => useElementWidth(ref));
    expect(result.current).toBe(834);

    const observer = ManualResizeObserver.instances[0];
    expect(observer).toBeDefined();
    // 真实浏览器里回调与"盒子已变"是同时发生的，所以更新的是节点的 rect，不是 entry。
    ref.current!.getBoundingClientRect = () => rectOf(1034.4);
    act(() => {
      observer.callback(
        [{ contentRect: { width: 1034 } } as ResizeObserverEntry],
        observer as unknown as ResizeObserver,
      );
    });
    expect(result.current).toBe(1034);
  });

  it("容器被隐藏（量到 0）时退回 fallback，而不是把表格压成 0", () => {
    stubObservableResizeObserver();
    const ref = hostWithWidth(834);
    const { result } = renderHook(() => useElementWidth(ref, 1170));
    const observer = ManualResizeObserver.instances[0];

    ref.current!.getBoundingClientRect = () => rectOf(0);
    act(() => {
      observer.callback(
        [{ contentRect: { width: 0 } } as ResizeObserverEntry],
        observer as unknown as ResizeObserver,
      );
    });
    expect(result.current).toBe(1170);
  });

  it("宿主的 padding/border 从宽度里扣掉（否则表格会顶出容器）", () => {
    // jsdom 的 getComputedStyle 不给 padding 求值（返回空串），直接桩掉它。
    const spy = vi.spyOn(window, "getComputedStyle").mockReturnValue({
      paddingLeft: "16px",
      paddingRight: "16px",
      borderLeftWidth: "1px",
      borderRightWidth: "1px",
    } as unknown as CSSStyleDeclaration);
    const ref = hostWithWidth(1200);
    const { result } = renderHook(() => useElementWidth(ref));
    spy.mockRestore();
    expect(result.current).toBe(1166);
  });
});
