// SPDX-License-Identifier: Apache-2.0
/**
 * 菜单选区快照（ISSUE-006）：字段 / 预览块两条路径的纯函数判定。
 *
 * 守：①真实输入框按 selectionStart/End 固化；②静态预览块按 DOM 选区算纯文本下标，
 * 并按元素取常驻写回目标（不依赖活动预览标记）；③空选区 / 纯空白 / 非可编辑元素放行；
 * ④两块预览同时存在时，右键哪块就固化哪块的目标（串字段反证）。
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  registerPreviewField,
  registerRichField,
  resetInlineMarkFieldsForTests,
  type RichFieldTarget,
} from "../editor/lastFocusedTextarea";
import type { RichValue } from "../inline/richRuns";
import { readInlineMenuSelection } from "./inlineMarkMenuSelection";

const text = (value: RichValue) => value.text;

function makeTarget(initial: RichValue): { target: RichFieldTarget; commits: RichValue[] } {
  const commits: RichValue[] = [];
  const snapshot = { ...initial };
  return {
    commits,
    target: {
      read: () => ({ text: snapshot.text, runs: snapshot.runs }),
      commit: (next: RichValue) => {
        commits.push(next);
        snapshot.text = next.text;
        snapshot.runs = next.runs;
      },
    },
  };
}

function mountStatic(text: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "rf-inline-mark-static";
  root.setAttribute("role", "textbox");
  const segment = document.createElement("span");
  segment.className = "rf-inline-mark-segment";
  segment.textContent = text;
  root.appendChild(segment);
  document.body.appendChild(root);
  return root;
}

/** 在静态块里按纯文本下标选区（与既有预览测试同型）。 */
function selectInStatic(root: HTMLElement, start: number, end: number): void {
  const textNode = root.querySelector(".rf-inline-mark-segment")!.firstChild as Text;
  const selection = window.getSelection()!;
  selection.setBaseAndExtent(textNode, start, textNode, end);
}

beforeEach(() => {
  resetInlineMarkFieldsForTests();
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
  resetInlineMarkFieldsForTests();
});

describe("readInlineMenuSelection · 字段", () => {
  it("真实 input 非空选区 → 固化 field 快照与显式写回目标", () => {
    const input = document.createElement("input");
    input.value = "alpha beta gamma";
    input.selectionStart = 6;
    input.selectionEnd = 10;
    document.body.appendChild(input);
    const { target } = makeTarget({ text: "alpha beta gamma", runs: [] });
    registerRichField(input, target);

    const snapshot = readInlineMenuSelection(input);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.kind).toBe("field");
    expect(snapshot!.fieldElement).toBe(input);
    expect(snapshot!.range).toEqual({ start: 6, end: 10 });
    expect(snapshot!.selectedText).toBe("beta");
    expect(snapshot!.richTarget).toBe(target);
  });

  it("空选区 / 纯空白选区 → null（放行原生菜单）", () => {
    const input = document.createElement("input");
    input.value = "alpha beta";
    input.selectionStart = 3;
    input.selectionEnd = 3;
    document.body.appendChild(input);
    expect(readInlineMenuSelection(input)).toBeNull();

    input.value = "   beta";
    input.selectionStart = 0;
    input.selectionEnd = 3;
    expect(readInlineMenuSelection(input)).toBeNull();
  });
});

describe("readInlineMenuSelection · 预览块", () => {
  it("静态块选区 → 固化 preview 快照与该块的写回目标", () => {
    const root = mountStatic("alpha beta gamma");
    const { target } = makeTarget({ text: "alpha beta gamma", runs: [] });
    registerPreviewField(root, target);
    selectInStatic(root, 6, 10);

    const snapshot = readInlineMenuSelection(root.firstChild!);
    expect(snapshot).not.toBeNull();
    expect(snapshot!.kind).toBe("preview");
    expect(snapshot!.hostElement).toBe(root);
    expect(snapshot!.fieldElement).toBeUndefined();
    expect(snapshot!.range).toEqual({ start: 6, end: 10 });
    expect(snapshot!.selectedText).toBe("beta");
    expect(snapshot!.richTarget).toBe(target);
  });

  it("两块预览并存：右键 B 块只固化 B 的目标，不抢 A（串字段反证）", () => {
    const rootA = mountStatic("aaaa");
    const rootB = mountStatic("bbbb");
    const a = makeTarget({ text: "aaaa", runs: [] });
    const b = makeTarget({ text: "bbbb", runs: [] });
    registerPreviewField(rootA, a.target);
    registerPreviewField(rootB, b.target);
    // 活动标记被 A 抢占，但右键落在 B。
    selectInStatic(rootB, 1, 3);

    const snapshot = readInlineMenuSelection(rootB.firstChild!);
    expect(snapshot!.kind).toBe("preview");
    expect(snapshot!.richTarget).toBe(b.target);
    expect(text(a.target.read())).toBe("aaaa");
    expect(text(b.target.read())).toBe("bbbb");
  });

  it("预览块内无选区 → null", () => {
    const root = mountStatic("alpha beta");
    const { target } = makeTarget({ text: "alpha beta", runs: [] });
    registerPreviewField(root, target);
    expect(readInlineMenuSelection(root.firstChild!)).toBeNull();
  });

  it("非可编辑元素 → null", () => {
    const div = document.createElement("div");
    document.body.appendChild(div);
    expect(readInlineMenuSelection(div)).toBeNull();
    expect(readInlineMenuSelection(null)).toBeNull();
  });
});
