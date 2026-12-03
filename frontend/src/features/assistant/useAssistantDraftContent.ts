// SPDX-License-Identifier: Apache-2.0
/**
 * 助手输入区正文草稿，按**会话**隔离（#04）。
 *
 * 为什么不是页面里多一个 useState：`/新对话` 只应该"开一段空会话"，旧正文得留在它所属
 * 的那段会话里；草稿态（还没建会话）单独占一个 key。把三本账（当前值 / 每个 key 的值 /
 * 当前 key）收在一个 hook 里，页面只拿 `[content, setContent]`，不必再关心切换时序。
 *
 * 与 `useSlashDraft` 同一口径：会话键 = `conversation:<id>`，草稿态 = `draft`。
 */
import { useCallback, useEffect, useRef, useState } from "react";

const DRAFT_KEY = "draft";

function contentKeyOf(conversationId: number | null): string {
  return conversationId === null ? DRAFT_KEY : `conversation:${conversationId}`;
}

export function useAssistantDraftContent(
  conversationId: number | null,
  askParam: string | null,
): [string, (next: string) => void] {
  // `?ask=` 是"预填、不自动发送"的入口（工作台等处跳过来时带一句现成的问题）。
  const [content, setContentState] = useState(() => (askParam ?? "").slice(0, 4000));
  const keyRef = useRef(DRAFT_KEY);
  const byKey = useRef<Map<string, string>>(new Map());
  const contentKey = contentKeyOf(conversationId);

  // 写入口只此一个：把值记到**当前** key 下，再更新渲染值。
  const setContent = useCallback((next: string) => {
    byKey.current.set(keyRef.current, next);
    setContentState(next);
  }, []);

  useEffect(() => {
    if (keyRef.current === contentKey) return;
    keyRef.current = contentKey;
    setContentState(byKey.current.get(contentKey) ?? "");
  }, [contentKey]);

  // 首帧（含 ?ask 预填）要把当前内容登记到自己的 key 下，否则"切走再切回"会丢。
  useEffect(() => {
    if (!byKey.current.has(keyRef.current)) byKey.current.set(keyRef.current, content);
    // 只登记首帧；后续写入由 setContent 负责。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return [content, setContent];
}
