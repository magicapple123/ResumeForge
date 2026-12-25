// SPDX-License-Identifier: Apache-2.0
/**
 * 行内右键菜单的**动作执行**（ISSUE-006）：复制 / 全选 / 标记串回退 / AI 写回目标拼装。
 *
 * 菜单快照在右键那一刻固化了字段、选区与显式写回目标；这里所有动作都只用快照，
 * 点击时不再读 `window.getSelection()` / `getFocusedField()`，避免焦点被工具条 / 弹层
 * 抢走后写到别的字段上。
 */
import { copyTextToClipboard } from "../../../utils/clipboard";
import {
  applyInlineEdit,
  setPreviewFieldRange,
  type RichFieldTarget,
} from "../editor/lastFocusedTextarea";
import { replaceRichRange } from "../inline/richRangeReplace";
import {
  targetFromFieldSelection,
  targetFromRichPreview,
  type ReplaceResult,
  type SelectionTarget,
} from "../../ai-polish/selectionTarget";
import type { InlineEdit } from "./inlineMarks";
import type { InlineMarkCommit } from "./InlineMarkButtons";
import type { MenuSnapshot } from "./inlineMarkMenuSelection";

/** 复制快照选中的文字（原样保留首尾空白，不 trim）。 */
export function copySnapshotText(snapshot: MenuSnapshot): Promise<boolean> {
  return copyTextToClipboard(snapshot.selectedText, document, { trim: false });
}

/** 全选：文本域 focus + 全选；预览块选中原生节点内容并同步记忆选区。 */
export function selectAllSnapshot(snapshot: MenuSnapshot): void {
  const length = snapshot.text.length;
  if (snapshot.fieldElement) {
    const field = snapshot.fieldElement;
    field.focus();
    field.setSelectionRange(0, length);
    return;
  }
  const root = snapshot.hostElement;
  if (!root) return;
  root.focus();
  const range = document.createRange();
  range.selectNodeContents(root);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  setPreviewFieldRange(root, { start: 0, end: length });
}

/**
 * 标记串兼容路径：把一次 edit 写回快照固化的字段，再上报宿主提交。
 *
 * 返回"是否真的改了"（规则层返回未改动时不制造空历史点 / 不关闭菜单）。
 */
export function commitMarkupEdit(
  snapshot: MenuSnapshot,
  edit: InlineEdit,
  onCommit: (next: InlineMarkCommit) => void,
): boolean {
  if (edit.text === snapshot.text) return false;
  if (snapshot.fieldElement) applyInlineEdit(edit, snapshot.fieldElement);
  onCommit({ text: edit.text, selection: { start: edit.start, end: edit.end } });
  return true;
}

/** 预览块写回闭包：校验选区未被抢占，再按显式区间替换 runs。 */
function replaceRichFor(snapshot: MenuSnapshot): (nextText: string) => ReplaceResult {
  const target: RichFieldTarget | null = snapshot.richTarget ?? null;
  const { start, end } = snapshot.range;
  return (nextText: string) => {
    if (!target) return { ok: false, reason: "no-selection" };
    const current = target.read();
    // 选区已被别的字段抢占 / 原文被改过：不写坏，拒绝这次回填。
    if (current.text.slice(start, end) !== snapshot.selectedText) {
      return { ok: false, reason: "no-selection" };
    }
    const next = replaceRichRange(current, { start, end }, nextText);
    // 预览块写回后高亮新文本区间（ISSUE-006）：`end` 是替换前旧选区末尾，新文本变长时
    // 只高亮前半段、变短时越界；提交区间必须按新文本长度重算。
    target.commit(next, { start, end: start + nextText.length });
    return { ok: true };
  };
}

/**
 * 拼装 AI 润色 / 写作增强的写回目标。
 *
 * 字段路径走 `targetFromFieldSelection`；预览块挂 `replaceRich` 闭包，
 * `replaceSelection` 优先消费这条闭包，不直接改预览 DOM。
 */
export function buildAiTarget(snapshot: MenuSnapshot): SelectionTarget | null {
  if (snapshot.fieldElement) {
    return targetFromFieldSelection(
      snapshot.fieldElement,
      snapshot.range.start,
      snapshot.range.end,
    );
  }
  const root = snapshot.hostElement;
  if (!root) return null;
  return targetFromRichPreview(
    root,
    snapshot.range.start,
    snapshot.range.end,
    snapshot.selectedText,
    replaceRichFor(snapshot),
  );
}
