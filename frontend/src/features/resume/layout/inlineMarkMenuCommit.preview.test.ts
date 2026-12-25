// SPDX-License-Identifier: Apache-2.0
/**
 * 预览块写回后的高亮选区（ISSUE-006）：`buildAiTarget` 的 `replaceRich` 闭包在替换
 * runs 后提交的 `selection` 必须是**新文本区间** `{ start, start + nextText.length }`。
 *
 * 旧实现回传替换前选区的 `end`：新文本变长只高亮前半段，变短则越界 / 错位。
 */
import { afterEach, describe, expect, it } from "vitest";
import { registerPreviewField, resetInlineMarkFieldsForTests } from "../editor/lastFocusedTextarea";
import type { RichValue } from "../inline/richRuns";
import { buildAiTarget } from "./inlineMarkMenuCommit";
import type { MenuSnapshot } from "./inlineMarkMenuSelection";

interface CommitCall {
  next: RichValue;
  selection: { start: number; end: number };
}

function setup(initial: RichValue) {
  const element = document.createElement("div");
  element.className = "rf-inline-mark-static";
  element.textContent = initial.text;
  document.body.append(element);
  const commits: CommitCall[] = [];
  const target = {
    read: () => initial,
    commit: (next: RichValue, selection: { start: number; end: number }) => {
      commits.push({ next, selection });
    },
  };
  registerPreviewField(element, target);
  return { element, target, commits };
}

function snapshotOf(
  element: HTMLElement,
  target: MenuSnapshot["richTarget"],
  fullText: string,
  start: number,
  selectedText: string,
): MenuSnapshot {
  return {
    kind: "preview",
    text: fullText,
    range: { start, end: start + selectedText.length },
    selectedText,
    element,
    hostElement: element,
    richTarget: target,
  };
}

afterEach(() => {
  document.body.innerHTML = "";
  resetInlineMarkFieldsForTests();
});

describe("buildAiTarget · 预览块替换后高亮新文本区间", () => {
  it("替换文本比原文长：selection.end = start + 新文本长度，slice 恰为新文本", () => {
    const { element, target: richTarget, commits } = setup({ text: "前缀短后缀", runs: [] });
    const snapshot = snapshotOf(element, richTarget, "前缀短后缀", 2, "短");
    const target = buildAiTarget(snapshot)!;
    expect(target.kind).toBe("rich-preview");

    expect(target.replaceRich?.("很长的替换文本")).toEqual({ ok: true });
    expect(commits).toHaveLength(1);
    const { next, selection } = commits[0];
    expect(selection).toEqual({ start: 2, end: 2 + "很长的替换文本".length });
    expect(next.text.slice(selection.start, selection.end)).toBe("很长的替换文本");
    expect(next.text).toBe("前缀很长的替换文本后缀");
  });

  it("替换文本比原文短：selection 不沿用旧 end，slice 恰为新文本", () => {
    const {
      element,
      target: richTarget,
      commits,
    } = setup({
      text: "前缀一段很长的原文后缀",
      runs: [],
    });
    const snapshot = snapshotOf(element, richTarget, "前缀一段很长的原文后缀", 2, "一段很长的原文");
    const target = buildAiTarget(snapshot)!;

    expect(target.replaceRich?.("新")).toEqual({ ok: true });
    expect(commits).toHaveLength(1);
    const { next, selection } = commits[0];
    expect(selection).toEqual({ start: 2, end: 3 });
    expect(next.text.slice(selection.start, selection.end)).toBe("新");
    expect(next.text).toBe("前缀新后缀");
  });
});
