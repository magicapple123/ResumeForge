// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色 / 写作增强的**外部意图桥接**（ISSUE-010）。
 *
 * 制作台行内格式字段的右键菜单（`InlineMarkContextMenu`）自己接管了选字右键，
 * 全局 `AiPolishLayer` 的 document 监听在 `.rf-inline-mark-host` 内显式让位（防止两张菜单
 * 叠出）。为了把「AI 润色 / 写作增强」接回这一块字段，这里走一条纯意图队列：
 * 行内菜单点菜单项时只发一条意图，`AiPolishLayer` 订阅后复用现有的卡片 / 写作弹窗链路。
 *
 * 为什么不直接在菜单里挂 `AiPolishCard`：那样会与 AppShell 里的 `AiPolishLayer`
 * 的 card / writing 状态分裂（两套打开态）。为什么这个 store 不 import `resume/*`：
 * 避免与 `ai-polish → resume/writing/*` 形成模块循环。
 */
import type { SelectionTarget } from "./selectionTarget";

export type AiPolishIntentKind = "aiPolish" | "writing";

/** 一次 AI 意图：写回目标 + 右键落点（视口坐标，供卡片落位夹取）。 */
export interface AiPolishIntent {
  target: SelectionTarget;
  x: number;
  y: number;
}

type IntentListener = (kind: AiPolishIntentKind, intent: AiPolishIntent) => void;

const listeners = new Set<IntentListener>();

/** 订阅意图；返回退订函数。 */
export function subscribeAiPolishIntent(listener: IntentListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function dispatch(kind: AiPolishIntentKind, intent: AiPolishIntent): void {
  for (const listener of listeners) listener(kind, intent);
}

/** 请求 AI 润色：`AiPolishLayer` 收到后打开润色卡片。 */
export function requestAiPolish(target: SelectionTarget, x: number, y: number): void {
  dispatch("aiPolish", { target, x, y });
}

/** 请求写作增强：`AiPolishLayer` 收到后打开写作弹窗（需有简历作用域）。 */
export function requestWriting(target: SelectionTarget, x: number, y: number): void {
  dispatch("writing", { target, x, y });
}
