// SPDX-License-Identifier: Apache-2.0
/**
 * 窄屏判定（<768）：页头头像的悬停信息卡只在有鼠标的宽度上启用。
 *
 * 触屏没有 hover，点一下就是"聚焦"，卡片会盖住头像并挡住它自己的点击目标——
 * 所以窄屏下退回"点击进我的资料"这一条既有行为（台账 §35 的可访问性第 4 条）。
 *
 * 断点与 `mobile.css` 的 768 档同源，但这里写成 **max-width**：jsdom 的 `matchMedia` 桩
 * 恒返回 `matches: false`，换成 min-width 判定的话"在测试里永远算窄屏"，悬停行为就测不到了。
 *
 * 用 `useSyncExternalStore` 而不是 `useState` + `useEffect`：读的是浏览器真实状态，
 * 不需要在 effect 里"先同步一次再订阅"，也就没有首帧闪一下宽屏形态的问题。
 */
import { useSyncExternalStore } from "react";

export const NARROW_VIEWPORT_QUERY = "(max-width: 767px)";

function subscribeNarrowViewport(onChange: () => void): () => void {
  const media = window.matchMedia(NARROW_VIEWPORT_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function isNarrowViewport(): boolean {
  return window.matchMedia(NARROW_VIEWPORT_QUERY).matches;
}

/** 服务端 / 静态渲染没有 `window`，一律按"宽屏"处理（与浏览器的默认布局一致）。 */
function serverSnapshot(): boolean {
  return false;
}

/** 当前视口是否窄屏（<768）。 */
export function useNarrowViewport(): boolean {
  return useSyncExternalStore(subscribeNarrowViewport, isNarrowViewport, serverSnapshot);
}
