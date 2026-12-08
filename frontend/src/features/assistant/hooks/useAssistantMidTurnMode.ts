// SPDX-License-Identifier: Apache-2.0
/**
 * 「生成中再发一条」模式的**钩子边界**（清单 #17）。
 *
 * 为什么单独一个文件：设置值要在三处被读——输入区工具栏（决定第二枚按钮长什么样）、
 * 提交入口（`useAssistantQueuedSend.submit` 决定排队还是打断）、设置卡（回显）。
 * 前两处只关心「模式」这一个字段，不该顺手把整份设置对象和缓存实现塞进组件；这里只暴露
 * 两个薄接口：`useAssistantMidTurnMode()`（组件订阅）与 `getAssistantMidTurnMode()`
 * （事件回调里同步读）。
 *
 * 缓存与订阅的实现在 `assistantTurnSettings.ts`，本文件不复制真相：
 * - 取数仍由 `useAssistantQueuedSend` 挂载时的一次 `ensureAssistantTurnSettingLoaded()` 负责；
 * - 缓存没就绪时快照就是 `queue`（出厂值），所以工具栏单独渲染也不会凭空发请求。
 */
import { useSyncExternalStore } from "react";
import {
  getAssistantTurnSettingSnapshot,
  subscribeAssistantTurnSetting,
} from "../assistantTurnSettings";
import type { AssistantMidTurnMode } from "../assistantTurnSettings";

/** 同步读取当前模式（给事件回调用：submit / 点击处理里不需要重渲染）。 */
export function getAssistantMidTurnMode(): AssistantMidTurnMode {
  return getAssistantTurnSettingSnapshot().mid_turn_mode;
}

/** 组件订阅模式变化：设置页保存后工具栏无需刷新即换按钮。 */
export function useAssistantMidTurnMode(): AssistantMidTurnMode {
  return useSyncExternalStore(
    subscribeAssistantTurnSetting,
    getAssistantMidTurnMode,
    getAssistantMidTurnMode,
  );
}
