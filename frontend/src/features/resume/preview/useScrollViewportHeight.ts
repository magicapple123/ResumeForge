// SPDX-License-Identifier: Apache-2.0
/**
 * #11：当前滚动容器的可视高度（px）。0 = 量不到（jsdom / 还没布局 / 外没有滚动祖先）。
 *
 * 精确预览的加载占位要按「用户现在能看到多高」来撑，并 `position: sticky` 吸在滚动区
 * 顶端：主预览里滚动的是弹窗 `.ant-modal-body`，制作台里是右栏滚动区——两者都不是
 * `.resume-preview-body` 自己（它 `overflow: visible`）。所以从锚点元素向上找第一个
 * `overflow-y: auto|scroll` 且 `clientHeight > 0` 的祖先。
 */
import { useEffect, useState } from "react";
import type { RefObject } from "react";

function findScrollParent(node: HTMLElement | null): HTMLElement | null {
  let current = node?.parentElement ?? null;
  while (current && current !== document.body) {
    const style = getComputedStyle(current);
    if ((style.overflowY === "auto" || style.overflowY === "scroll") && current.clientHeight > 0) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

export function useScrollViewportHeight(ref: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const scroller = findScrollParent(node);
    if (!scroller) return;
    const apply = () => {
      const next = Math.round(scroller.clientHeight);
      setHeight((previous) => (previous === next ? previous : next));
    };
    apply();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", apply);
      return () => window.removeEventListener("resize", apply);
    }
    const observer = new ResizeObserver(apply);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [ref]);

  return height;
}
