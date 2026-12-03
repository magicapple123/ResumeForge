// SPDX-License-Identifier: Apache-2.0
/**
 * 面试官设定卡的「宽屏档」判定（06）。
 *
 * ## 为什么按**卡片宽度**而不是视口宽度
 *
 * 这张卡铺满父容器的可用宽度（`modules-interview-setup.css`，2026-12 起不再限宽居中）。同一个
 * 1440 的视口，侧栏展开与否、页面容器留多少边，卡片实际能拿到 1150 还是 780 是两回事；用
 * `@media` 会在「视口很宽但卡片被挤窄」时误判成宽屏档。样式侧的间距/内边距已经用
 * `@container` 解决了，这里只为**控件尺寸**服务——antd 的 `size` 是 JS 侧属性（`controlHeight`
 * 走 CSS-in-JS token，没有开 `cssVar` 时 CSS 改不动），只能把宽度量出来再传给 `Form`。
 *
 * ## 阈值和 CSS 对齐
 *
 * `SETUP_CARD_WIDE_MIN_WIDTH` 必须与 `modules-interview-setup.css` 里
 * `@container rf-setup-card (min-width: 900px)` 的数值一致，否则会出现"间距是宽屏档、
 * 控件还是小尺寸"的错位。`modules-interview-setup.test.ts` 把这两处钉在一起。
 *
 * ## jsdom 下的行为
 *
 * jsdom 不要布局，`getBoundingClientRect()` 返回 0，于是保持**紧凑档**（与改动前的唯一
 * 档位一致）——现有用例全部按紧凑档断言，不受影响；宽屏档由纯函数 `isSetupCardWide`
 * 的单测覆盖。
 */
import { useLayoutEffect, useRef, useState } from "react";

/**
 * 宽屏档的卡片宽度下限（px）。
 *
 * 900 的取法：1280 视口下卡片实测约 990–1040px（宽屏档），1024 视口下约 760–800px
 * （仍是紧凑档），两档之间留出侧栏开合的抖动余量。卡片改为铺满父容器后，1440 及以上的
 * 视口只会更宽（1920 下实测 1630px），判定口径与阈值都不用跟着动。
 */
export const SETUP_CARD_WIDE_MIN_WIDTH = 900;

/** 纯函数形式的判据：宽度达到阈值即宽屏档。抽出来是为了不依赖 DOM 就能测。 */
export function isSetupCardWide(width: number): boolean {
  return Number.isFinite(width) && width >= SETUP_CARD_WIDE_MIN_WIDTH;
}

/** 观察结果：`ref` 挂到设定卡的根元素，`wide` 为 true 时切「控件略增高」的那一档。 */
export interface SetupCardWide {
  ref: React.RefObject<HTMLDivElement | null>;
  wide: boolean;
}

/**
 * 盯住设定卡根元素的宽度，返回是否进入宽屏档。
 *
 * 首次测量放在 `useLayoutEffect` 里同步做：等 `ResizeObserver` 的第一枪会先按紧凑档画
 * 一帧，宽屏上用户能看到控件"跳"一下变高。观察器只负责后续变化（窗口缩放、侧栏开合）。
 */
export function useSetupCardWide(): SetupCardWide {
  const ref = useRef<HTMLDivElement | null>(null);
  const [wide, setWide] = useState(false);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = (width: number) => {
      setWide(isSetupCardWide(width));
    };
    // 首帧同步量一次（jsdom 下为 0 → 紧凑档）。
    measure(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      // contentRect 是内容盒宽度；卡片 1px 边框的差值远小于阈值间隔，不影响判定。
      measure(entry.contentRect.width);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);

  return { ref, wide };
}
