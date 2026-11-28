// SPDX-License-Identifier: Apache-2.0
/**
 * `/` 命令面板与输入区之间的最小事件总线（台账 #26）。
 *
 * 为什么需要它：有些命令要动的状态**不在输入区里**——「视角」弹层挂在页头
 * （`personas/PersonaSwitcher.tsx`），数据权限下拉在工具栏里（`composer/PermissionMenu.tsx`），
 * 「新对话」的草稿态由页面的会话 hook 持有。把这三样都通过 props 串到输入区，等于让
 * 每一层都多转手一个只被一条命令用到的回调。
 *
 * 所以这里只有一个方向：输入区（或任何发起方）广播一条命令，关心它的组件自己订阅。
 * 事件带 `surface` 是为了区分「整页」与「投投浮窗」——两者会同时挂载（`AppShell` 里
 * 浮窗与 `/assistant` 路由各自渲染一个 `AssistantPage`），发起方不需要知道有谁在听。
 *
 * 刻意不用 React context：会让 `AssistantComposer` 多一个必须包在最外层的 Provider，
 * 而浅测试（只渲染输入区）就得先搭一层壳。`CustomEvent` 在 jsdom 里同样可测。
 */

/** 输入区能广播的动作。新增一条命令就在这里加一个字面量。 */
export type AssistantCommandAction =
  | "new-conversation"
  | "persona-menu"
  | "permission-menu";

/** 命令来自哪个助手界面（同一条命令会被两个界面同时收到）。 */
export type AssistantCommandSurface = "page" | "floating";

export interface AssistantCommandDetail {
  action: AssistantCommandAction;
  surface: AssistantCommandSurface;
}

/** 事件名带项目前缀，避免与浏览器/第三方的事件撞名。 */
export const ASSISTANT_COMMAND_EVENT = "resumeforge:assistant-command";

interface BusWindow {
  dispatchEvent: (event: Event) => boolean;
  addEventListener: (type: string, listener: (event: Event) => void) => void;
  removeEventListener: (type: string, listener: (event: Event) => void) => void;
}

/** `window` 可能不存在（SSR / 纯 node 测试）；拿不到就退化成"没人订阅"。 */
function busWindow(): BusWindow | null {
  if (typeof window === "undefined") return null;
  return window as unknown as BusWindow;
}

/** `CustomEvent` 构造器同样可能缺失（同上），缺失时不抛错、直接不发。 */
function makeEvent(detail: AssistantCommandDetail): Event | null {
  if (typeof CustomEvent === "function") {
    return new CustomEvent<AssistantCommandDetail>(ASSISTANT_COMMAND_EVENT, { detail });
  }
  return null;
}

/** 广播一条命令；没有订阅者时静默（命令是加速器，不是必须成功的动作）。 */
export function requestAssistantCommand(
  action: AssistantCommandAction,
  surface: AssistantCommandSurface = "page",
): void {
  const target = busWindow();
  if (target === null) return;
  const event = makeEvent({ action, surface });
  if (event === null) return;
  target.dispatchEvent(event);
}

/**
 * 订阅命令，返回退订函数（`useEffect` 直接返回它即可）。
 *
 * `accept` 用来筛 surface：不传就是"任何界面发来的都算"。筛选放在订阅方而不是广播方，
 * 因为广播方（输入区）并不知道自己是不是当前可见的那个界面。
 */
export function onAssistantCommand(
  handler: (detail: AssistantCommandDetail) => void,
  accept?: (detail: AssistantCommandDetail) => boolean,
): () => void {
  const target = busWindow();
  if (target === null) return () => undefined;
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<AssistantCommandDetail>).detail;
    if (detail === undefined || detail === null) return;
    if (accept !== undefined && !accept(detail)) return;
    handler(detail);
  };
  target.addEventListener(ASSISTANT_COMMAND_EVENT, listener);
  return () => target.removeEventListener(ASSISTANT_COMMAND_EVENT, listener);
}
