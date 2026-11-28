// SPDX-License-Identifier: Apache-2.0
/**
 * 草稿态「临时对话」（L-13）：会话还不存在时先决定是否不记忆，等第一句话真正建会话时
 * 随 `POST /conversations` 的 `memory_off` 一起写入。
 *
 * 与 `personaDraft.ts` / `groupDraft.ts` 同一模式：模块级 `Map<surface, boolean>` +
 * `useSyncExternalStore`。写方是「新对话」下拉与页头胶囊；读方是页头（草稿态展示）与
 * `useAssistantConversations.createConversation`（懒创建时取走）。
 *
 * 取走即清空：同一份草稿不会被第二段会话复用；普通「新对话」显式写 false，
 * 因此临时状态永远不会被下一条普通对话继承。
 */
import { useSyncExternalStore } from "react";
import type { AssistantSurface } from "../../../types";

const drafts = new Map<AssistantSurface, boolean>();
const listeners = new Set<() => void>();

function read(surface: AssistantSurface): boolean {
  return drafts.get(surface) ?? false;
}

function write(surface: AssistantSurface, next: boolean): void {
  if (next === read(surface)) return;
  if (next) drafts.set(surface, true);
  else drafts.delete(surface);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 草稿态是否「临时对话」（页头胶囊在草稿态也显示）。 */
export function useDraftMemoryOff(surface: AssistantSurface): boolean {
  return useSyncExternalStore(
    subscribe,
    () => read(surface),
    () => false,
  );
}

/** 设定草稿态临时对话：普通入口显式 false，临时入口 true（都不发请求）。 */
export function setDraftMemoryOff(surface: AssistantSurface, next: boolean): void {
  write(surface, next);
}

/** 取走草稿标记并清空：建会话时调用，返回值作为 `memory_off` 上送。 */
export function takeDraftMemoryOff(surface: AssistantSurface): boolean {
  const next = read(surface);
  if (next) write(surface, false);
  return next;
}

/** 清空草稿标记（切到普通新对话 / 测试隔离）。 */
export function resetMemoryDraft(surface: AssistantSurface): void {
  write(surface, false);
}

/** 测试隔离用：清空全部 surface 的草稿。 */
export function resetAllMemoryDrafts(): void {
  drafts.clear();
  for (const listener of listeners) listener();
}
