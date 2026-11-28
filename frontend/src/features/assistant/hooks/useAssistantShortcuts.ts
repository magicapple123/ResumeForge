// SPDX-License-Identifier: Apache-2.0
/**
 * 助手界面的两条快捷键（台账 #33）：`Esc` 停止生成、`Cmd/Ctrl+K` 聚焦输入框。
 *
 * ## 为什么监听在 `document` 而不是 textarea 上
 *
 * `Esc` 的作用是"别再说了"，用户此刻的焦点常常**不在**输入框里（刚点了消息、滚了列表、
 * 点开了思考过程）。挂在 textarea 上就只能停一半场景。`Cmd/Ctrl+K` 同理——它本身就是
 * "把焦点抢回输入框"的动作，前提是焦点在别处。
 *
 * ## 冒泡顺序：一次 `Esc` 只关一层
 *
 * antd 的 Modal / Dropdown / Popover 都会自己处理 `Esc`（关闭自己），而它们监听在
 * 各自的容器上，先于 `document` 冒泡。所以这里只要**发现界面上有打开的浮层就直接让路**：
 * 用户按一次 `Esc` 关掉弹层，再按一次才是"停止生成"。判定用类名而不是 `aria`——
 * antd 关掉的浮层是 `display: none` 或带 `-hidden` 类残留在 DOM 里的，不能算"打开"。
 *
 * ## 为什么只在这一页生效
 *
 * 不做全局快捷键：编辑器页、简历页里 `Esc`/`Cmd+K` 有自己的语义（退出编辑、插入链接），
 * 抢过来会变成"在简历里按 Esc 把助手停了"。这个 hook 只由 `AssistantComposer` 挂载，
 * 而它只出现在助手界面（整页 + 投投浮窗）。
 */

import { useEffect, useRef } from "react";

/**
 * 会被 `Esc` 先关掉的那些浮层。
 *
 * `.ant-dropdown-hidden` / `.ant-popover-hidden` / `[aria-hidden="true"]` 是"还在 DOM 里但
 * 已经关掉"的形态，不能算打开——否则关过一次弹层之后 `Esc` 就永远停不了生成。
 */
const OVERLAY_SELECTOR = [
  ".ant-modal-wrap",
  ".ant-dropdown:not(.ant-dropdown-hidden)",
  ".ant-popover:not(.ant-popover-hidden)",
  ".ant-drawer-content-wrapper",
  "[data-assistant-overlay-open='true']",
].join(",");

/** 元素是否真的可见（`display:none` / `visibility:hidden` 都算不可见）。 */
function isVisible(element: Element): boolean {
  if (element.getAttribute("aria-hidden") === "true") return false;
  const html = element as HTMLElement;
  if (html.style !== undefined && html.style.display === "none") return false;
  return true;
}

/** 界面上是否有一个"该先被 Esc 关掉"的浮层。 */
export function hasOpenAssistantOverlay(root: ParentNode | null = null): boolean {
  const scope: ParentNode | null = root ?? (typeof document === "undefined" ? null : document);
  if (scope === null) return false;
  const nodes = Array.from(scope.querySelectorAll(OVERLAY_SELECTOR));
  return nodes.some(isVisible);
}

export interface AssistantShortcutOptions {
  /** `Esc`：返回 true 表示已处理（调用方不再做别的）。 */
  onEscape: () => void;
  /** `Cmd/Ctrl+K`：把焦点交给输入框。 */
  onFocusComposer: () => void;
  /** 关掉整个机制（例如输入区还没准备好）。 */
  enabled?: boolean;
}

export function useAssistantShortcuts({
  onEscape,
  onFocusComposer,
  enabled = true,
}: AssistantShortcutOptions): void {
  // 回调每次渲染都是新函数：放进 ref，避免因为依赖变化反复拆装监听器。
  // 赋值写在 effect 里（而不是渲染期）：渲染期写 ref 会让 React 的 lint 规则报警，
  // 也确实没必要——按键发生时读到的一定是上一次提交的值，对这两个动作完全够用。
  const escapeRef = useRef(onEscape);
  const focusRef = useRef(onFocusComposer);
  useEffect(() => {
    escapeRef.current = onEscape;
    focusRef.current = onFocusComposer;
  });

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    const handler = (event: KeyboardEvent) => {
      // 已经有人处理过（例如 `/` 面板自己关掉自己）就不再动作：一次按键只做一件事。
      if (event.defaultPrevented) return;
      // 中文输入法合成期间 Esc 是"取消候选词"，不是界面命令。
      if (event.isComposing) return;
      if (event.key === "Escape") {
        if (hasOpenAssistantOverlay()) return;
        escapeRef.current();
        return;
      }
      const isK = event.key === "k" || event.key === "K";
      if (isK && (event.metaKey || event.ctrlKey)) {
        // 不拦的话浏览器会打开地址栏搜索（Chrome / Edge 的默认行为）。
        event.preventDefault();
        focusRef.current();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [enabled]);
}
