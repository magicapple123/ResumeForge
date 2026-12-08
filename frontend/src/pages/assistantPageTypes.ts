// SPDX-License-Identifier: Apache-2.0
import type { AssistantSurface } from "../types";
import type { AssistantInitialPrompt } from "../features/assistant/hooks/useAssistantSendOnce";

export interface AssistantPageProps {
  /**
   * 挂载后把焦点送进输入框。投投浮窗（`TouTouAssistantCard`）打开时传 `true`：
   * 卡片是常驻面板，浮窗里这一份页面随卡片开关整体重新挂载，所以一个布尔量就够。
   */
  autoFocusComposer?: boolean;
  compact?: boolean;
  surface?: AssistantSurface;
  /**
   * 浮窗形态的「问助手」请求（清单 #12）：落在输入框里的是 `text`，`autoSend` 为真时
   * 只发一次。页面形态不用它——那边走 `?ask=` / `?send=1`。
   */
  initialPrompt?: AssistantInitialPrompt | null;
  /** 浮窗形态发送完成后回调：宿主据此把请求清掉，避免关掉再开重复发送。 */
  onInitialPromptConsumed?: () => void;
}
