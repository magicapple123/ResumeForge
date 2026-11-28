// SPDX-License-Identifier: Apache-2.0
/**
 * `useCtrlWheelZoom` 共用钩子（#10）：
 * - 到顶 / 到底仍 `preventDefault`（#8 的边界泄漏根因）；
 * - 非 Ctrl/Cmd 手势放行，普通滚轮照常滚动；
 * - 累积满 80px 才换档，触控板小步事件不跳档；
 * - 累积像素 200ms 不用就复位；
 * - `enabled = false`（非 ready）时不拦浏览器缩放。
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRef } from "react";
import { ZOOM_STEPS } from "./zoomSteps";
import { useCtrlWheelZoom } from "./useCtrlWheelZoom";

function wheel(target: Element, init: WheelEventInit): WheelEvent {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function Harness({
  enabled = true,
  initialIndex = 1,
}: {
  enabled?: boolean;
  initialIndex?: number;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { zoomIndex, zoom } = useCtrlWheelZoom({
    rootRef,
    scrollRef,
    enabled,
    steps: ZOOM_STEPS,
    initialIndex,
  });
  return (
    <div ref={rootRef} data-testid="root">
      <div ref={scrollRef} data-testid="scroll">
        <span data-testid="zoom-label">
          {zoomIndex}:{Math.round(zoom * 100)}%
        </span>
      </div>
    </div>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useCtrlWheelZoom", () => {
  it("在 200% 边界上继续 Ctrl+滚轮：拦住浏览器缩放，档位仍是 200%", () => {
    render(<Harness initialIndex={ZOOM_STEPS.length - 1} />);
    const event = wheel(screen.getByTestId("root"), { deltaY: -100, ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(screen.getByTestId("zoom-label")).toHaveTextContent("200%");
  });

  it("普通滚轮不拦：长文档还要能上下翻", () => {
    render(<Harness />);
    const event = wheel(screen.getByTestId("root"), { deltaY: -100 });
    expect(event.defaultPrevented).toBe(false);
    expect(screen.getByTestId("zoom-label")).toHaveTextContent("100%");
  });

  it("累积满 80px 才换档：两小步各 40px，第一步不跳、第二步才跳", () => {
    render(<Harness />);
    const root = screen.getByTestId("root");

    const first = wheel(root, { deltaY: -40, ctrlKey: true });
    expect(first.defaultPrevented).toBe(true);
    expect(screen.getByTestId("zoom-label")).toHaveTextContent("100%");

    const second = wheel(root, { deltaY: -40, ctrlKey: true });
    expect(second.defaultPrevented).toBe(true);
    expect(screen.getByTestId("zoom-label")).toHaveTextContent("125%");
  });

  it("累积像素 200ms 不用就复位：两次 50px 中间隔过复位窗口，都不换档", () => {
    render(<Harness />);
    const root = screen.getByTestId("root");

    wheel(root, { deltaY: -50, ctrlKey: true });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    wheel(root, { deltaY: -50, ctrlKey: true });

    expect(screen.getByTestId("zoom-label")).toHaveTextContent("100%");
  });

  it("enabled = false（非 ready）时不拦 Ctrl+滚轮：空白预览不该吃掉浏览器缩放", () => {
    render(<Harness enabled={false} />);
    const event = wheel(screen.getByTestId("root"), { deltaY: -100, ctrlKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(screen.getByTestId("zoom-label")).toHaveTextContent("100%");
  });
});
