// SPDX-License-Identifier: Apache-2.0
/**
 * 「待执行命令」草稿（04）：选中命令**只**写进这里，发送才执行。
 *
 * 三条决定，都是为了让"两段式"真的站得住：
 *
 * 1. **只放一条**：一段草稿最多一条待执行命令，选新的直接替换旧的。命令是"这一下要做什么"，
 *    两条同时待发就没有可解释的执行顺序。
 * 2. **按会话归属**：`conversationId` 是归属键（草稿态还没有 id 时用 `draft`）。切到别的
 *    会话时这里读不到旧值，切回来又还在——命令不会跟着正文串台。
 * 3. **存在模块级 store 里，不放组件 state**：整页助手与投投浮窗会同时挂载两个
 *    `AssistantComposer`，而页面切会话时输入框不一定重挂载。store + `useSyncExternalStore`
 *    让"谁改的都对所有输入区可见"，也省掉一层要串到底的 props。
 *
 * 这里**只**存结构化 id（`SlashCommandId`），文案在渲染时 `t()` 取：切语言后标签要跟着变。
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { SlashCommandId } from "./slashCommands";

/** 会话归属键：草稿态（还没有会话 id）单独一档。 */
export function slashDraftKey(conversationId: number | null | undefined): string {
  return conversationId === null || conversationId === undefined
    ? "draft"
    : `conversation:${conversationId}`;
}

const drafts = new Map<string, SlashCommandId>();
const listeners = new Set<() => void>();

function emit(): void {
  // 复制一份再遍历：订阅者在回调里退订（组件卸载）不该影响这一轮广播。
  [...listeners].forEach((listener) => listener());
}

/** 读某个会话的待执行命令（没有就是 `null`）。 */
export function readSlashDraft(key: string): SlashCommandId | null {
  return drafts.get(key) ?? null;
}

/** 写某个会话的待执行命令；`null` 等于清掉。同一条命令重复写不广播（幂等）。 */
export function writeSlashDraft(key: string, command: SlashCommandId | null): void {
  const current = drafts.get(key) ?? null;
  if (current === command) return;
  if (command === null) drafts.delete(key);
  else drafts.set(key, command);
  emit();
}

/** 订阅草稿变化（`useSyncExternalStore` 用）。 */
export function subscribeSlashDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 清空所有会话的待执行命令（测试隔离用；运行时不调用）。 */
export function resetSlashDrafts(): void {
  drafts.clear();
  emit();
}

export interface SlashDraftState {
  /** 当前会话的待执行命令；`null` = 没有。 */
  command: SlashCommandId | null;
  /** 选中一条命令（替换旧的）。 */
  select: (command: SlashCommandId) => void;
  /** 移除标签 / 执行完清场。 */
  clear: () => void;
}

/** 当前会话的待执行命令（跨输入区共享）。 */
export function useSlashDraft(conversationId: number | null | undefined): SlashDraftState {
  const key = slashDraftKey(conversationId);
  const subscribe = useCallback(
    (listener: () => void) => subscribeSlashDraft(listener),
    // 订阅与 key 无关（一个广播集合），依赖列表保持空：切会话不必重新订阅。
    [],
  );
  const getSnapshot = useCallback(() => readSlashDraft(key), [key]);
  const command = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const select = useCallback((next: SlashCommandId) => writeSlashDraft(key, next), [key]);
  const clear = useCallback(() => writeSlashDraft(key, null), [key]);

  return useMemo(() => ({ command, select, clear }), [command, clear, select]);
}
