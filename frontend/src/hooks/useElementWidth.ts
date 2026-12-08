// SPDX-License-Identifier: Apache-2.0
/**
 * 量一个元素**内容盒**的宽度（表格窄宽度策略的判据）。
 *
 * ## 为什么不用 `useMediaQuery`
 *
 * 侧栏可折叠：同一视口下表格能拿到的宽度能差约 200px。`@media` 只能读视口，于是同一个
 * 断点下"这张表放得下、那张放不下"，还逼着每张表各写一套魔法阈值。这里把宿主元素的
 * 宽度量出来，交给 `features/tables/columnFit` 用列宽算档。
 *
 * ## 首帧必须是同步的
 *
 * 用 `useLayoutEffect`：它在浏览器**绘制前**跑，量到的宽度在同一次提交里写回 state，
 * 用户不会先看到"全列 + 横滚"、再跳成"收列"。换成 `useEffect` 就会多刷一帧，看起来像
 * 页面抖了一下（这是本条需求最初的现象）。
 *
 * 初始 state 先给兜底值（而不是 0）：0 会让第一帧按"极窄"渲染，比按"兜底宽度"更糟。
 *
 * ## 兜底口径
 *
 * - 调用方传了 `fallback`：量不到（`getBoundingClientRect()` 返回 0，例如元素在
 *   `display: none` 的分页里、或是 jsdom）就用它。三张表都传自己的"理想列宽和"——
 *   宁可全显 + 横滚，也不凭空调走用户的数据列；元素一可见 `ResizeObserver` 会立刻纠正。
 * - 没传：`window.innerWidth - 258`，与 `theme/breakpoints.ts` 注释里的换算口径一致
 *   （侧栏 200 + 内容内边距 48 + 滚动条约 10）。
 */
import { useCallback, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

/**
 * 视口宽度换算成内容盒宽度时要减掉的量：侧栏 200 + 内容内边距 48 + 滚动条约 10。
 * 与 `theme/breakpoints.ts` 文件头那句注释同一个口径。
 */
export const VIEWPORT_CONTENT_INSET = 258;

/** 没传 `fallback` 时的兜底：按当前视口粗估内容盒宽。 */
function viewportFallbackWidth(): number {
  if (typeof window === "undefined") return 0;
  const viewport = Number(window.innerWidth);
  if (!Number.isFinite(viewport)) return 0;
  return Math.max(0, Math.round(viewport - VIEWPORT_CONTENT_INSET));
}

/**
 * 量出内容盒宽度的**精确浮点值**（不减到整数）。
 *
 * `clientWidth` / `ResizeObserver.contentRect` 都会把 1100.59 报成 1101，
 * 而表格按 1101 排就会比容器宽 0.41px——浏览器判定溢出，`.ant-table-content`
 * 立刻长出一条横向滚动条（thumb 几乎占满整轨，看起来就是表格底下一根灰条）。
 * 只有 `getBoundingClientRect().width` 保留小数，所以在这里自己扣掉 padding/border。
 */
function preciseContentWidth(node: HTMLElement): number {
  const rect = node.getBoundingClientRect().width;
  if (!Number.isFinite(rect) || rect <= 0) return 0;
  const style = getComputedStyle(node);
  const px = (value: string): number => {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const box =
    px(style.paddingLeft) +
    px(style.paddingRight) +
    px(style.borderLeftWidth) +
    px(style.borderRightWidth);
  return Math.max(0, rect - box);
}

/**
 * 订阅某元素的宽度（内容盒，**向下取整**）。
 *
 * @param ref 宿主元素。表格把它挂在包裹层（不是 `<table>` 本身：表格宽度由 `scroll.x`
 *   决定，量它会得到"已经按列宽算好的值"，失去"容器能给多少"这个信息）。
 * @param fallback 量不到宽度时用的值。不传则按视口粗估（见文件头）。
 */
export function useElementWidth<T extends HTMLElement>(
  ref: RefObject<T | null>,
  fallback?: number,
): number {
  const resolve = useCallback(
    () => Math.max(0, Math.floor(fallback ?? viewportFallbackWidth())),
    [fallback],
  );
  const [width, setWidth] = useState(resolve);

  // 首帧同步量一次：`useLayoutEffect` 在绘制前跑，收列不会闪。
  useLayoutEffect(() => {
    const node = ref.current;
    const commit = (measured: number) => {
      // 向下取整：宁可少 1px（右侧一条看不见的缝），也不能多 1px 出滚动条。
      setWidth(Number.isFinite(measured) && measured > 0 ? Math.floor(measured) : resolve());
    };
    if (!node) {
      commit(0);
      return undefined;
    }
    // jsdom 里 clientWidth 恒为 0，`getBoundingClientRect` 是测试桩，两者都走同一函数。
    commit(preciseContentWidth(node));
    // jsdom 里 `ResizeObserver` 是空壳（存在但从不回调）：首帧那一次测量已经够了。
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => {
      // 不用 `entry.contentRect.width`：它会被取整，正是横滚条的来源。
      commit(preciseContentWidth(node));
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [ref, resolve]);

  return width;
}
