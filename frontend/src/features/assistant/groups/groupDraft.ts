// SPDX-License-Identifier: Apache-2.0
/**
 * 草稿态分组（L-12）：会话还不存在时先选好的分组名存在这里，等第一句话真正建会话时
 * 随 `POST /conversations` 的 `group_name` 一起写入。
 *
 * 与 `personaDraft.ts` 同一模式：模块级 `Map<surface, string>` + `useSyncExternalStore`。
 * 写方是侧栏空组的「在此组新建对话」，读方是 `useAssistantConversations.createConversation`
 * （懒创建时取走）；中间隔着组件层，穿 props 不划算。
 *
 * 取走即清空：同一份草稿不会被第二段会话复用；普通「新对话」不会继承临时分组。
 */
import { useSyncExternalStore } from "react";
import type { AssistantSurface } from "../../../types";

const drafts = new Map<AssistantSurface, string>();
const listeners = new Set<() => void>();

function read(surface: AssistantSurface): string {
  return drafts.get(surface) ?? "";
}

function write(surface: AssistantSurface, next: string): void {
  if (next === read(surface)) return;
  if (next) drafts.set(surface, next);
  else drafts.delete(surface);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前草稿分组（只读展示用；没有则为空串）。 */
export function useDraftGroup(surface: AssistantSurface): string {
  return useSyncExternalStore(
    subscribe,
    () => read(surface),
    () => "",
  );
}

/** 设定草稿分组：点空组的「在此组新建对话」时调用（不发请求）。 */
export function setDraftGroup(surface: AssistantSurface, name: string): void {
  write(surface, name.trim());
}

/** 取走草稿分组并清空：建会话时调用，返回值作为 `group_name` 上送。 */
export function takeDraftGroup(surface: AssistantSurface): string {
  const name = read(surface);
  if (name) write(surface, "");
  return name;
}

/** 清空草稿分组（用户改走普通「新对话」时）。 */
export function resetDraftGroup(surface: AssistantSurface): void {
  write(surface, "");
}

/** 测试隔离用：清空全部 surface 的草稿。 */
export function resetGroupDraft(): void {
  drafts.clear();
  for (const listener of listeners) listener();
}
