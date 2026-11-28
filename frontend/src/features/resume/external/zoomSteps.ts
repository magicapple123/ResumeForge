// SPDX-License-Identifier: Apache-2.0
/**
 * 原件预览的缩放档位与"Ctrl + 滚轮"的判定（#16）。
 *
 * 抽成纯函数是因为滚轮事件的语义最容易写反：浏览器里「向上滚」是 `deltaY < 0`，
 * 而缩放应该"向上 = 放大"；触控板还会给出小数、`deltaMode` 也各家不同。把判定收在
 * 这一处，组件只负责 `preventDefault` 与重画，测试也不用起一个 pdf.js 画布。
 */

/** 缩放档位：只在几个整数档之间跳，避免出现 83.7% 这种读数。 */
export const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2] as const;

/** 默认档位 = 100%（1:1 的索引）。 */
export const DEFAULT_ZOOM_INDEX = 1;

/** 一档：`deltaY < 0`（向上）放大，`> 0`（向下）缩小，等于 0（纯横向滚动）不动。 */
export function nextZoomIndex(current: number, deltaY: number): number {
  if (deltaY === 0) return current;
  const next = deltaY < 0 ? current + 1 : current - 1;
  return Math.min(ZOOM_STEPS.length - 1, Math.max(0, next));
}

/** 滚轮事件里与缩放有关的那几个字段（结构类型，测试不必造 `WheelEvent`）。 */
export interface ZoomWheel {
  deltaY: number;
  ctrlKey: boolean;
  metaKey: boolean;
}

/**
 * 只有 `Ctrl`（Windows / Linux）或 `Cmd`（macOS）按住时才缩放；其余滚轮**照常滚动**。
 *
 * 这里只回答"是不是缩放手势"，不把"到顶/到底"混进来——后者仍要 `preventDefault()`，
 * 否则浏览器会在用户想停在上限时把整页放大。
 */
export function isZoomGesture(wheel: ZoomWheel): boolean {
  return wheel.ctrlKey || wheel.metaKey;
}
