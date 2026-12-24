// SPDX-License-Identifier: Apache-2.0
/**
 * 右键菜单/浮层的统一关闭路径：滚动（捕获）、resize、窗口失焦、以及可选的"点空白"。
 *
 * 从 `features/resume/editor/useChipMenuDismiss.ts` 提升而来（2026-11-04）：那份实现
 * 同时服务字段 chip 菜单、页签菜单与排版浮层，问题 25 起由四个右键实现共用。
 *
 * `closeOnOutsidePointer` 默认关（**必须保留这个默认**）：`ChipStylePopover` 复用本 hook
 * 只想要"滚动/resize/失焦"这一半语义——浮层里的 antd Select 弹层也 portal 到 body，
 * 按 pointerdown 关会把正在选颜色的操作打断。
 *
 * 菜单是 portal 到 body 的，所以"点自己不算点空白"只能按选择器排除，不能用 contains。
 */

import { useEffect } from "react";
import type { CloseReason } from "./overlayPresenceStore";

/** 菜单/浮层自身（portal 到 body 的容器）——点它们不算"点空白"。 */
const MENU_SURFACES = [
  ".rf-ctx-menu",
  ".ant-dropdown",
  ".ant-dropdown-menu",
  ".ant-select-dropdown",
  ".ant-picker-dropdown",
  ".document-chip-menu-anchor",
  // 排版浮层（`.document-chip-style-popover`，照片框卡复用同一个类）自己就是滚动容器
  // （`max-height` + `overflow: auto`）。不把它列进来时，在卡里滚轮往下翻会命中下面的
  // "滚动就关"——卡片整张消失（2026-12-14 用户截图：滚一下就没了）。
  ".document-chip-style-popover",
];

export interface MenuDismissOptions {
  /** true = 在菜单外任意 `pointerdown` 时关闭（右键菜单需要，浮层不需要）。 */
  closeOnOutsidePointer?: boolean;
}

/** 事件源是否落在菜单/浮层自身（portal 到 body，不能用 contains 判断）。 */
export function isInsideMenuSurface(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest(MENU_SURFACES.join(","));
}

export function useMenuDismiss(
  open: boolean,
  onClose: (reason?: CloseReason) => void,
  options: MenuDismissOptions = {},
) {
  const { closeOnOutsidePointer = false } = options;
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(MENU_SURFACES.join(","))) return;
      onClose("outside");
    };
    // capture：内部容器（.document-editor 等）的滚动也要关——scroll 不冒泡。
    // 但菜单**自身**的滚动容器要排除：在菜单里滚轮翻项不应该把菜单关掉（#15）。
    const onScroll = (event: Event) => {
      if (isInsideMenuSurface(event.target)) return;
      onClose("scroll");
    };
    const onResize = () => onClose("resize");
    const onBlur = () => onClose("blur");
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onBlur);
    if (closeOnOutsidePointer) window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
      if (closeOnOutsidePointer) window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [closeOnOutsidePointer, open, onClose]);
}
