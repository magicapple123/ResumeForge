// SPDX-License-Identifier: Apache-2.0
/**
 * 划词「问助手」的命令通道（清单 #12）。
 *
 * 与 `features/assistant/assistantCommandBus.ts` 同构：浮条只知道"用户点了问助手"，
 * 至于悬浮球要不要打开、助手页要不要挂载，由 `AppShell` 那一层订阅后决定。刻意不用
 * React context —— 浮条挂在 `TouTouOrb` 里，而球与浮窗是同级的兄弟节点，套一层 Provider
 * 只会让浅浅的测试多搭一层壳。
 *
 * 与 `?autosend=1` 的区别：那是**邮件分析专用**的一次性发送（只在 `mail_message_id`
 * 场景生效）。通用自动发送走 `send=1`，由落地页做一次性守卫，两者不共用。
 */

export interface AskAssistantRequest {
  /** 已经拼好、按 4000 字规则截断过的输入框正文（选中文本 + 换行 + 后缀）。 */
  prompt: string;
  /** 落地后是否直接发送这一问（默认 false：只预填）。 */
  autoSend: boolean;
}

/** 事件名带项目前缀，避免与浏览器/第三方事件撞名。 */
export const ASK_ASSISTANT_EVENT = "resumeforge:ask-assistant";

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

/** 请求打开完整助手会话（悬浮球或助手页由调用方先按设置分派好）。 */
export function requestAskAssistant(request: AskAssistantRequest): void {
  const target = busWindow();
  if (target === null) return;
  if (typeof CustomEvent !== "function") return;
  target.dispatchEvent(
    new CustomEvent<AskAssistantRequest>(ASK_ASSISTANT_EVENT, { detail: request }),
  );
}

/** 订阅请求，返回退订函数（`useEffect` 直接返回它即可）。 */
export function onAskAssistant(listener: (request: AskAssistantRequest) => void): () => void {
  const target = busWindow();
  if (target === null) return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<AskAssistantRequest>).detail;
    if (detail === undefined || detail === null) return;
    if (!detail.prompt.trim()) return;
    listener(detail);
  };
  target.addEventListener(ASK_ASSISTANT_EVENT, handler);
  return () => target.removeEventListener(ASK_ASSISTANT_EVENT, handler);
}
