// SPDX-License-Identifier: Apache-2.0
/**
 * `useInlineMenuMeasure` 守卫（ISSUE-002 总控走查整改）：
 *
 * - 同一节点上 ResizeObserver **只 attach 一次**：回调里不重复 disconnect/observe，
 *   否则重挂会再次触发 RO 初始通知，形成每帧重测的死循环；
 * - 尺寸没变时 `menuSize` 沿用旧对象引用，不产生新的渲染；
 * - 节点变化（或下一轮打开）时才重新 attach；卸载时 disconnect 并清空观察节点。
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RefObject } from "react";
import { useInlineMenuMeasure } from "./useInlineMenuMeasure";

const originalResizeObserver = window.ResizeObserver;

function rectOf(width: number, height: number): DOMRect {
  return {
    width,
    height,
    top: 0,
    left: 0,
    right: width,
    bottom: height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect;
}

function nodeWithSize(width: number, height: number): HTMLDivElement {
  const node = document.createElement("div");
  node.getBoundingClientRect = () => rectOf(width, height);
  return node;
}

class ManualResizeObserver {
  static instances: ManualResizeObserver[] = [];
  static observeCalls = 0;
  static disconnectCalls = 0;
  callback: ResizeObserverCallback;
  observed: Element | null = null;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    ManualResizeObserver.instances.push(this);
  }

  observe(el: Element): void {
    this.observed = el;
    ManualResizeObserver.observeCalls += 1;
  }

  unobserve(): void {}

  disconnect(): void {
    ManualResizeObserver.disconnectCalls += 1;
    this.observed = null;
  }

  fire(): void {
    this.callback(
      [{ contentRect: { width: 200, height: 180 } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }
}

function stubObserver(): void {
  ManualResizeObserver.instances = [];
  ManualResizeObserver.observeCalls = 0;
  ManualResizeObserver.disconnectCalls = 0;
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

/** 把 ref 指到一个带尺寸的节点，等本轮测量落定。 */
async function attachNode(
  ref: RefObject<HTMLDivElement | null>,
  node: HTMLDivElement,
): Promise<void> {
  await act(async () => {
    ref.current = node;
    await waitFor(() =>
      expect(ManualResizeObserver.instances.some((o) => o.observed === node)).toBe(true),
    );
  });
}

describe("useInlineMenuMeasure · Observer 只 attach 一次", () => {
  it("连续 N 次 RO 回调不重复 observe/disconnect，尺寸不变时引用稳定", async () => {
    stubObserver();
    const node = nodeWithSize(200, 180);
    const { result } = renderHook(() => useInlineMenuMeasure(true));
    await attachNode(result.current.popupRef, node);

    const observer = ManualResizeObserver.instances[0];
    expect(ManualResizeObserver.observeCalls).toBe(1);
    expect(ManualResizeObserver.disconnectCalls).toBe(0);
    const firstSize = result.current.menuSize;
    expect(firstSize).toEqual({ width: 200, height: 180 });

    await act(async () => {
      for (let i = 0; i < 3; i += 1) {
        observer.fire();
        await waitFor(() => expect(result.current.menuSize).not.toBeNull());
      }
    });

    expect(ManualResizeObserver.observeCalls).toBe(1);
    expect(ManualResizeObserver.disconnectCalls).toBe(0);
    expect(result.current.menuSize).toBe(firstSize);
  });

  it("节点变化时才重新 attach；卸载时 disconnect 并清空观察节点", async () => {
    stubObserver();
    const node1 = nodeWithSize(200, 180);
    const first = renderHook(() => useInlineMenuMeasure(true));
    await attachNode(first.result.current.popupRef, node1);
    expect(ManualResizeObserver.observeCalls).toBe(1);
    expect(ManualResizeObserver.instances[0].observed).toBe(node1);

    act(() => first.unmount());
    expect(ManualResizeObserver.disconnectCalls).toBe(1);

    const node2 = nodeWithSize(210, 190);
    const second = renderHook(() => useInlineMenuMeasure(true));
    await attachNode(second.result.current.popupRef, node2);

    expect(ManualResizeObserver.observeCalls).toBe(2);
    expect(ManualResizeObserver.instances[1].observed).toBe(node2);
    act(() => second.unmount());
    expect(ManualResizeObserver.disconnectCalls).toBe(2);
  });
});

describe("useInlineMenuMeasure · 无效测量与链接行实测（ISSUE-002 / R7）", () => {
  it("0×0 测量不被接受（menuSize 保持 null），变为有效尺寸后由 16ms 重试接住", async () => {
    stubObserver();
    const node = nodeWithSize(0, 0);
    const { result } = renderHook(() => useInlineMenuMeasure(true));
    await act(async () => {
      result.current.popupRef.current = node;
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(result.current.menuSize).toBeNull();

    node.getBoundingClientRect = () => rectOf(220, 280);
    await waitFor(() => expect(result.current.menuSize).toEqual({ width: 220, height: 280 }), {
      timeout: 600,
    });
  });

  it("linkMode 链接行高度由 linkRowRef.offsetHeight 实测并回传（供扣除预算）", async () => {
    stubObserver();
    const node = nodeWithSize(220, 280);
    const linkRow = document.createElement("div");
    Object.defineProperty(linkRow, "offsetHeight", { value: 42 });
    const { result } = renderHook(() => useInlineMenuMeasure(true));
    await act(async () => {
      result.current.popupRef.current = node;
      result.current.linkRowRef.current = linkRow;
      window.dispatchEvent(new Event("resize"));
    });
    await waitFor(() => expect(result.current.menuSize).toEqual({ width: 220, height: 280 }));
    await waitFor(() => expect(result.current.linkRowHeight).toBe(42));
  });
});
