// SPDX-License-Identifier: Apache-2.0
/**
 * `useElementWidth` 的行为守卫。
 *
 * jsdom 不求值布局：`getBoundingClientRect()` 恒为 0，setup.ts 里的 `ResizeObserver` 也是
 * 空壳（存在但从不回调）。所以这里分两种路径钉住：
 *
 * 1. **量不到**（真实 jsdom 的形态）→ 用 `fallback`；不传 `fallback` 时按
 *    `window.innerWidth - 258` 粗估；
 * 2. **量得到**（给元素换一个 `getBoundingClientRect`）→ 首帧就是这个宽度，缺省时再经
 *    `ResizeObserver` 的 `contentRect.width` 更新——这一条是"侧栏折叠 / 窗口缩放"的唯一来源。
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
  it("首帧（layout 阶段）就是量到的宽度，取整后写入", () => {
    const { result } = renderHook(() => useElementWidth(hostWithWidth(1200.6)));
    // 首帧同步：不需要等任何 effect / 观察器回调。
    expect(result.current).toBe(1201);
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
    act(() => {
      observer.callback(
        [{ contentRect: { width: 1034 } } as ResizeObserverEntry],
        observer as unknown as ResizeObserver,
      );
    });
    expect(result.current).toBe(1034);
  });

  it("容器被隐藏（观察器报 0）时退回 fallback，而不是把表格压成 0", () => {
    stubObservableResizeObserver();
    const ref = hostWithWidth(834);
    const { result } = renderHook(() => useElementWidth(ref, 1170));
    const observer = ManualResizeObserver.instances[0];

    act(() => {
      observer.callback(
        [{ contentRect: { width: 0 } } as ResizeObserverEntry],
        observer as unknown as ResizeObserver,
      );
    });
    expect(result.current).toBe(1170);
  });
});
