// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程时间窗的滑动插值 hook（ISSUE-019）。
 *
 * `(span, offset)` 变化时，把上一组 `{ leftDiff, rightDiff }` 用 rAF 在约 240ms 内
 * 插值到新一组；表头刻度、竖向网格与每一行都拿到同一组当前帧边界，天然逐帧同步，
 * 避免旧版各元素各自跑 CSS 过渡导致的线条 / 节点 / 刻度 / 网格脱节。
 *
 * - 连续点击：从当前插值值重新出发，可打断、不排队、不死锁；
 * - 卸载 / 外部重置：取消未完成的 rAF，不残留回调；
 * - 减弱动效：直接落到终态，不调度 rAF。
 */
import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import {
  easeOutCubic,
  lerpWindow,
  windowBounds,
  type TimelineSpan,
  type WindowBounds,
} from "./trackTimeline";

/** 单次滑动时长（ms），落在手册要求的 220–260ms 区间。 */
const SLIDE_DURATION_MS = 240;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function useTimelineSlide(span: TimelineSpan, offset: number): WindowBounds {
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const target = windowBounds(span, offset);
  const targetLeft = target.leftDiff;
  const targetRight = target.rightDiff;
  const [current, setCurrent] = useState<WindowBounds>(target);

  const rafRef = useRef<number | null>(null);
  const currentRef = useRef<WindowBounds>(target);

  useEffect(() => {
    const start = currentRef.current;
    const sameBounds = start.leftDiff === targetLeft && start.rightDiff === targetRight;

    if (reducedMotion || sameBounds) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      const terminal = { leftDiff: targetLeft, rightDiff: targetRight };
      currentRef.current = terminal;
      setCurrent(terminal);
      return;
    }

    const startTime = performance.now();
    const tick = (now: number) => {
      const raw = Math.min(1, (now - startTime) / SLIDE_DURATION_MS);
      const eased = easeOutCubic(raw);
      const next = lerpWindow(start, { leftDiff: targetLeft, rightDiff: targetRight }, eased);
      currentRef.current = next;
      setCurrent(next);
      if (raw < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [targetLeft, targetRight, reducedMotion]);

  return current;
}
