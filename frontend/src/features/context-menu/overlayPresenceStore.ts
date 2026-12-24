// SPDX-License-Identifier: Apache-2.0
/**
 * 中立浮层占用登记（ISSUE-004）：菜单 / AI 润色卡片 / 写作弹窗各自 acquire 一个 token，
 * 划词浮条据此判断"现在有没有别的浮层开着"，避免浮条与右键菜单 / 卡片叠在一起。
 *
 * 为什么独立成纯 TS 模块（不走 React Context、不 import 业务模块）：
 * `tou-tou`、`ai-polish`、`resume/layout` 互相不希望循环依赖；占用计数是模块级单例，
 * 组件用订阅或直接读快照都能拿到。
 *
 * 关闭事件带 `kind` 与 `reason`：只有 `kind === "menu" && reason === "escape"` 的关闭，
 * 且当前已无任何占用、选区原样未变，划词条才允许恢复一次；其余路径关闭都不自动复活。
 */

/** 浮层类别：恢复判定只认 `menu`；卡片 / 写作弹窗的任意关闭都不可恢复。 */
export type OverlayKind = "menu" | "ai-card" | "writing";

/** 关闭路径原因：供调用方按真实触发源标注，默认 `programmatic` 属非恢复类。 */
export type CloseReason =
  | "escape"
  | "action"
  | "outside"
  | "scroll"
  | "resize"
  | "blur"
  | "wheel"
  | "replaced"
  | "close-button"
  | "programmatic";

export interface OverlayCloseEvent {
  token: string;
  kind: OverlayKind;
  reason: CloseReason;
}

interface OverlayEntry {
  kind: OverlayKind;
}

const entries = new Map<string, OverlayEntry>();
const listeners = new Set<(event: OverlayCloseEvent | null) => void>();

function emit(event: OverlayCloseEvent | null): void {
  for (const listener of listeners) listener(event);
}

/** 登记占用；重复 acquire 同一 token 幂等（只刷新 kind，不重复发事件）。 */
export function acquireOverlay(token: string, kind: OverlayKind): void {
  const existing = entries.get(token);
  if (existing && existing.kind === kind) return;
  entries.set(token, { kind });
  emit(null);
}

/**
 * 释放占用并发布关闭事件；token 未占用时静默返回（幂等，卸载兜底重复调用安全）。
 * `reason` 由调用方按真实关闭路径给：Esc = escape、点菜单项 = action、点外部 = outside …
 */
export function releaseOverlay(token: string, reason: CloseReason): void {
  const entry = entries.get(token);
  if (!entry) return;
  entries.delete(token);
  emit({ token, kind: entry.kind, reason });
}

/** 当前占用快照（供 `useSyncExternalStore` 与纯判断使用）。 */
export function getOverlaySnapshot(): { count: number; tokens: ReadonlySet<string> } {
  return { count: entries.size, tokens: new Set(entries.keys()) };
}

/** 有没有指定类型的浮层开着；不传 kind 时任一占用即算。 */
export function hasOverlay(kind?: OverlayKind): boolean {
  if (kind === undefined) return entries.size > 0;
  for (const entry of entries.values()) {
    if (entry.kind === kind) return true;
  }
  return false;
}

/**
 * 订阅占用变化。监听器收到：
 * - `null`：有占用被 acquire / 释放后的快照变化（含打开、关闭收尾）；
 * - `OverlayCloseEvent`：某 token 被释放时的关闭事件（带 kind/reason）。
 */
export function subscribeOverlay(listener: (event: OverlayCloseEvent | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 测试用：清空占用与订阅者，防用例串状态。 */
export function resetOverlayPresenceForTests(): void {
  entries.clear();
  listeners.clear();
}
