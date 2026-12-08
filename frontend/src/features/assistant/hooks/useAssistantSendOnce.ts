// SPDX-License-Identifier: Apache-2.0
/**
 * 助手页的「预填并可自动发送一次」入口（清单 #12）。
 *
 * 两个来源共用这一份守卫：
 * - 页面形态：`/assistant?new=1&ask=…&send=1`（划词「问助手」在设置里选了「助手页」）；
 * - 浮窗形态：`AppShell` 把 `{text, autoSend}` 通过 `initialPrompt` 传下来。
 *
 * ## 为什么不能复用 `autosend=1`
 * `autosend` 是**邮件分析专用**（`useAssistantMailAnalysis`，只在 `mail_message_id` 场景
 * 生效，还要等邮件正文与两个权限开关就绪）。通用自动发送用 `send=1`，规则只有一条：
 * 落地后**只发一次**，发之前先把参数从 URL 上删掉——刷新 / 后退 / 重新挂载都不会重发。
 */
import { useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

/** 一次性发送的判据（纯函数，便于单测）：要发、没发过、正文真的非空。 */
export function shouldSendOnce(options: {
  requested: boolean;
  attempted: boolean;
  content: string;
}): boolean {
  return options.requested && !options.attempted && options.content.trim().length > 0;
}

/** 从查询参数里去掉一次性标记（保留其它参数与顺序无关的语义）。 */
export function stripSendParam(previous: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(previous);
  next.delete("send");
  return next;
}

export interface AssistantInitialPrompt {
  /** 已经拼好并截断过的正文。 */
  text: string;
  /** 是否落地即发送。 */
  autoSend: boolean;
}

interface Options {
  content: string;
  send: (text: string, clearContent: () => void) => void;
  setContent: (next: string) => void;
  /** 浮窗形态的预填请求（页面形态为 null，走 URL 参数）。 */
  initialPrompt?: AssistantInitialPrompt | null;
  /** 浮窗形态发送完成后回调，宿主据此把请求清掉（否则关掉再开会重复发送）。 */
  onInitialPromptConsumed?: () => void;
}

/**
 * 挂载后按需发送一次。声明在 `send` 就绪之后（页面里紧跟 `useAssistantStream`），
 * 因为发送链路本身要等会话与流式状态准备好。
 */
export function useAssistantSendOnce({
  content,
  send,
  setContent,
  initialPrompt,
  onInitialPromptConsumed,
}: Options): void {
  const [searchParams, setSearchParams] = useSearchParams();
  const sendRequested = searchParams.get("send") === "1";
  // 两个来源各用一个标记：浮窗可能在页面形态的 `send=1` 之外再带一次请求。
  const pageAttemptedRef = useRef(false);
  const promptAttemptedRef = useRef(false);

  const clearContent = useCallback(() => setContent(""), [setContent]);

  // 页面形态：先删 `send` 再发送（顺序与邮件分析一致：删失败也不能重发）。
  useEffect(() => {
    if (pageAttemptedRef.current) return;
    if (!shouldSendOnce({ requested: sendRequested, attempted: false, content })) return;
    pageAttemptedRef.current = true;
    setSearchParams(stripSendParam, { replace: true });
    send(content, clearContent);
  }, [clearContent, content, send, sendRequested, setSearchParams]);

  // 浮窗形态：正文由 `initialPrompt.text` 预填，发送后通知宿主清掉请求。
  useEffect(() => {
    if (promptAttemptedRef.current) return;
    if (!initialPrompt?.autoSend) return;
    const text = content.trim() ? content : initialPrompt.text;
    if (!shouldSendOnce({ requested: true, attempted: false, content: text })) return;
    promptAttemptedRef.current = true;
    send(text, clearContent);
    onInitialPromptConsumed?.();
  }, [clearContent, content, initialPrompt, onInitialPromptConsumed, send]);
}
