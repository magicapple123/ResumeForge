// SPDX-License-Identifier: Apache-2.0
/**
 * 行内菜单的**外部关闭监听**（ISSUE-002 / ISSUE-004 抽出）。
 *
 * - 菜单里（含链接输入框）放行；宿主卡片内只放行右键（交给 onContextMenu 重新定位），
 *   左键点卡片任何位置都关闭；
 * - Esc 在 capture 阶段拦截：`preventDefault` + `stopImmediatePropagation`，只关本菜单，
 *   不连带收起父级字段编辑器；
 * - 关闭原因由调用方的 `close` 写入（`escape` 不被晚到的外部事件覆盖）。
 */
import { useEffect, type RefObject } from "react";
import type { CloseReason } from "../../context-menu/overlayPresenceStore";

interface Options {
  popupRef: RefObject<HTMLDivElement | null>;
  hostRef: RefObject<HTMLDivElement | null>;
  close: (reason: CloseReason) => void;
}

/** 菜单打开期间挂 capture 阶段的 mousedown / Esc 监听；关闭即卸载。 */
export function useInlineMenuOutsideClose(
  open: boolean,
  { popupRef, hostRef, close }: Options,
): void {
  useEffect(() => {
    if (!open) return;
    // 注意类型：本模块的事件是原生 Event，不是 React 合成事件。
    // 用 mousedown 而不是 pointerdown：指针事件在部分环境（jsdom / 老 Safari）
    // 不冒泡到 document，菜单就会"点外不关"。
    const onMouseDown = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (popupRef.current?.contains(node)) return;
      if (hostRef.current?.contains(node) && (event as globalThis.MouseEvent).button === 2) return;
      close("outside");
    };
    // capture 阶段先于父级字段编辑器的 Esc 监听：拦住默认行为并阻断冒泡 / 同级后续监听。
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close("escape");
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDownCapture, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDownCapture, true);
    };
    // close 只做 setState，不依赖任何外部值（effect 只随 open 重挂）。
  }, [open, popupRef, hostRef, close]);
}
