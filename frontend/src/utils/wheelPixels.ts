// SPDX-License-Identifier: Apache-2.0
/**
 * 滚轮增量的像素折算（从预览缩放 hook 抽出的纯函数）。
 *
 * 外部简历原件预览与简历预览都要把 `deltaMode` 归一成像素，但前者不该为了一个
 * 常量去 import 一个 hook 模块；放在 `utils/` 里两边共用，测试也不必起 React。
 */

/** `DOM_DELTA_LINE` 下 `deltaY` 是行数：一行按 16px 折算（Chrome 的默认可视行高）。 */
export const WHEEL_LINE_HEIGHT_PX = 16;
/** `DOM_DELTA_PAGE` 下 `deltaY` 是页数：按一屏 A4 的未缩放高度折算，宁可偏大也不丢手感。 */
export const WHEEL_PAGE_HEIGHT_PX = 800;

/** 滚轮事件里与折算有关的那几个字段（结构类型，测试不必造 `WheelEvent`）。 */
export interface WheelPixelsEvent {
  deltaY: number;
  /** `0` = 像素（默认）、`1` = 行、`2` = 页。 */
  deltaMode?: number;
}

/** 把不同 `deltaMode` 的滚轮增量折算成像素。 */
export function wheelPixels(event: WheelPixelsEvent): number {
  const mode = event.deltaMode ?? 0;
  if (mode === 1) return event.deltaY * WHEEL_LINE_HEIGHT_PX;
  if (mode === 2) return event.deltaY * WHEEL_PAGE_HEIGHT_PX;
  return event.deltaY;
}
