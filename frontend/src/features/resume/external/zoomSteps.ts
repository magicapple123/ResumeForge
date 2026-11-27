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
 * 返回同一个索引 = "这次不是缩放手势"，调用方据此决定是否 `preventDefault()`——
 * 普通滚轮一旦被拦掉，用户就没法在长文档里上下翻，那比不能缩放更糟。
 */
export function zoomIndexForWheel(current: number, wheel: ZoomWheel): number {
  if (!wheel.ctrlKey && !wheel.metaKey) return current;
  return nextZoomIndex(current, wheel.deltaY);
}
