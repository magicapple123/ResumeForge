// SPDX-License-Identifier: Apache-2.0
/**
 * 卡片右键菜单的「这一下该归谁」判据（#08）。
 *
 * 进度行整块绑了右键菜单，但行里有**自带原生右键语义**的东西：职位外链图标，
 * 以及浮层里的输入框。这些都该由浏览器处理——右键链接要能「在新标签页打开」，右键
 * 输入框要能「粘贴」。命中这些元素时，行菜单必须让位。
 *
 * 岗位名不在名单里：2026-12-04（#6）它变成 `Ctrl＋单击` 的按钮，不再有"在新标签页打开"
 * 这种原生菜单动作，右键它照常出整行的动作菜单（与状态胶囊、⋮ 同一口径）。
 *
 * 为什么不在 antd 的 `onContextMenu` 里判断：rc-trigger 在调用子元素自己的
 * `onContextMenu` **之前**就 `preventDefault()` 了（`@rc-component/trigger` 的
 * contextMenu 分支），等我们拿到事件时原生菜单已经被取消——只能拦在更前面。
 *
 * 这里的做法是在卡片根节点上挂一个**捕获阶段**的原生监听：命中原生目标就
 * `stopPropagation()`。事件走不到 React 挂在根容器上的冒泡监听器，rc-trigger 既不开
 * 菜单、也不会 `preventDefault()`，浏览器照常弹它自己的菜单。
 */

import { useEffect } from "react";
import type { RefObject } from "react";
import { hasActiveTextSelection } from "../context-menu/selectionGuard";

/** 有自己原生右键语义的目标：链接、表单控件、可编辑区域。 */
const NATIVE_MENU_TARGETS = [
  "a[href]",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[contenteditable='']",
  "[contenteditable='plaintext-only']",
].join(",");

/**
 * 这次右键是否应该由浏览器自己处理（不弹行菜单）。
 *
 * 用 `closest` 而不是比对目标本身：事件目标常常是链接里的图标 `<svg>` 或输入框前的
 * 装饰节点，只看目标会漏判。
 */
export function keepsNativeContextMenu(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(NATIVE_MENU_TARGETS) !== null;
}

/**
 * 在 `ref` 指向的元素上守住原生右键语义（捕获阶段，该元素内部都受影响）。
 *
 * 两条让位条件：
 * 1. 目标自带原生菜单（链接 / 输入框 / 可编辑区域）；
 * 2. 当前有选中的文字——用户既然选了字，右键是在**处理这段文字**（复制、搜索），
 *    不是要整行的动作。
 *
 * 第 2 条必须在捕获阶段拦：共用的 `useDropdownContextMenu` 在 `onOpenChange` 里也会判
 * 一次选区，但那时 rc-trigger 已经 `preventDefault()` 了——结果是原生菜单被取消、行菜单
 * 又不开，右键"什么都没发生"。在这里 `stopPropagation()` 才是真的让位给浏览器。
 *
 * `ref` 是空的时候什么都不做：只读复用等场景下卡片不挂菜单，也就没有东西要拦。
 */
export function useNativeContextMenuGuard(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const guard = (event: MouseEvent) => {
      if (keepsNativeContextMenu(event.target) || hasActiveTextSelection()) {
        event.stopPropagation();
      }
    };
    node.addEventListener("contextmenu", guard, true);
    return () => node.removeEventListener("contextmenu", guard, true);
  }, [ref]);
}
