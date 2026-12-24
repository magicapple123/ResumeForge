// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程滑动插值 hook 单测（ISSUE-019）：挂载即终态、帧间插值、可打断重定向、
 * 卸载清理 rAF、减弱动效直达终态。rAF 与时钟全部由测试桩接管，不进入真实动画帧队列。
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { windowBounds, type TimelineSpan } from "./trackTimeline";
import { useTimelineSlide } from "./useTimelineSlide";

interface Props {
  span: TimelineSpan;
  offset: number;
}

describe("useTimelineSlide", () => {
  let rafSpy: ReturnType<typeof vi.fn>;
  let cancelSpy: ReturnType<typeof vi.fn>;
  let rafCallbacks: FrameRequestCallback[];
  let nowValue: number;

  beforeEach(() => {
    rafCallbacks = [];
    rafSpy = vi.fn((callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    cancelSpy = vi.fn();
    vi.stubGlobal("requestAnimationFrame", rafSpy);
    vi.stubGlobal("cancelAnimationFrame", cancelSpy);
    nowValue = 1000;
    vi.stubGlobal("performance", { now: () => nowValue });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mounts directly at the final target without scheduling a frame", () => {
    const { result } = renderHook(({ span, offset }: Props) => useTimelineSlide(span, offset), {
      initialProps: { span: 28, offset: 0 },
    });
    expect(result.current).toEqual(windowBounds(28, 0));
    expect(rafSpy).not.toHaveBeenCalled();
  });

  it("slides toward the new bounds and reaches the target at the last frame", () => {
    const { result, rerender } = renderHook(
      ({ span, offset }: Props) => useTimelineSlide(span, offset),
      { initialProps: { span: 28, offset: 0 } },
    );

    rerender({ span: 28, offset: 4 });
    expect(rafSpy).toHaveBeenCalledTimes(1);
    const first = rafCallbacks[0];

    // 第 0 帧：仍停在起点边界。
    act(() => first(nowValue));
    expect(result.current).toEqual(windowBounds(28, 0));

    // 跑到满时长：落到终态边界。
    act(() => first(nowValue + 240));
    expect(result.current).toEqual(windowBounds(28, 4));
  });

  it("re-targets from the current interpolated value when clicked again mid-slide", () => {
    const { result, rerender } = renderHook(
      ({ span, offset }: Props) => useTimelineSlide(span, offset),
      { initialProps: { span: 28, offset: 0 } },
    );

    rerender({ span: 28, offset: 4 });
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // 连续再点一次：旧 rAF 被取消，不排队、不死锁；新边界重新起帧。
    rerender({ span: 28, offset: 8 });
    expect(cancelSpy).toHaveBeenCalledWith(1);
    expect(rafSpy).toHaveBeenCalledTimes(2);

    const second = rafCallbacks[1];
    act(() => second(nowValue + 240));
    expect(result.current).toEqual(windowBounds(28, 8));
  });

  it("cancels the pending rAF on unmount", () => {
    const { rerender, unmount } = renderHook(
      ({ span, offset }: Props) => useTimelineSlide(span, offset),
      { initialProps: { span: 28, offset: 0 } },
    );
    rerender({ span: 28, offset: 4 });
    expect(rafCallbacks).toHaveLength(1);
    unmount();
    expect(cancelSpy).toHaveBeenCalledWith(1);
  });

  it("jumps to the target without scheduling rAF under reduced motion", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    );
    const { result, rerender } = renderHook(
      ({ span, offset }: Props) => useTimelineSlide(span, offset),
      { initialProps: { span: 28, offset: 0 } },
    );
    rerender({ span: 28, offset: 4 });
    expect(rafSpy).not.toHaveBeenCalled();
    expect(result.current).toEqual(windowBounds(28, 4));
  });
});
