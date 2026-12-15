// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-010 / ISSUE-007：静态预览块的 DOM 选区 ↔ 纯文本 offset 映射（ASCII fixtures）。
 *
 * 覆盖：跨 segment、反向拖选、边界（段首/段尾/整体首尾）、空段、选区在块外 / 部分在内。
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  domPointToTextOffset,
  isInlineMarkToolbarLayer,
  sameInlineRange,
  selectionRangeInElement,
} from "./inlineMarkPreview";

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

/** 按部件长度建一个静态块（部件可以是空串 = 空段）。 */
function buildStatic(text: string, parts: number[]): HTMLElement {
  const root = document.createElement("div");
  root.className = "rf-inline-mark-static";
  let cursor = 0;
  for (const length of parts) {
    const span = document.createElement("span");
    span.className = "rf-inline-mark-segment";
    span.textContent = text.slice(cursor, cursor + length);
    cursor += length;
    root.appendChild(span);
  }
  document.body.appendChild(root);
  return root;
}

function textNodeOf(root: HTMLElement, index: number): Text {
  return root.querySelectorAll(".rf-inline-mark-segment")[index].firstChild as Text;
}

describe("selectionRangeInElement", () => {
  it("maps a selection inside one segment", () => {
    const root = buildStatic("abcdef", [3, 3]);
    const node = textNodeOf(root, 0);
    window.getSelection()!.setBaseAndExtent(node, 1, node, 3);
    expect(selectionRangeInElement(root)).toEqual({ start: 1, end: 3 });
  });

  it("maps a selection across segments by cumulative text offset", () => {
    const root = buildStatic("abcdefgh", [2, 3, 3]);
    const first = textNodeOf(root, 0);
    const third = textNodeOf(root, 2);
    window.getSelection()!.setBaseAndExtent(first, 1, third, 2);
    // "b" + "cde" + "fg" = offsets [1, 7)
    expect(selectionRangeInElement(root)).toEqual({ start: 1, end: 7 });
  });

  it("returns ascending offsets for a reversed (backwards) selection", () => {
    const root = buildStatic("abcdef", [3, 3]);
    const first = textNodeOf(root, 0);
    const second = textNodeOf(root, 1);
    // anchor in the later segment, focus in the earlier one
    window.getSelection()!.setBaseAndExtent(second, 2, first, 1);
    expect(selectionRangeInElement(root)).toEqual({ start: 1, end: 5 });
  });

  it("handles boundaries at the very start / end and element boundaries", () => {
    const root = buildStatic("abcdef", [3, 3]);
    const first = textNodeOf(root, 0);
    const second = textNodeOf(root, 1);
    window.getSelection()!.setBaseAndExtent(root, 0, second, 3);
    expect(selectionRangeInElement(root)).toEqual({ start: 0, end: 6 });
    window.getSelection()!.setBaseAndExtent(first, 0, root, 2);
    expect(selectionRangeInElement(root)).toEqual({ start: 0, end: 6 });
  });

  it("skips empty segments without shifting later offsets", () => {
    const root = buildStatic("abcdef", [2, 0, 2, 2]);
    const spans = root.querySelectorAll(".rf-inline-mark-segment");
    const first = spans[0].firstChild as Text;
    const last = spans[3].firstChild as Text;
    window.getSelection()!.setBaseAndExtent(first, 1, last, 1);
    expect(selectionRangeInElement(root)).toEqual({ start: 1, end: 5 });
    expect(domPointToTextOffset(root, last, 0)).toBe(4);
  });

  it("keeps offsets right when a nested highlight span splits a segment", () => {
    const root = buildStatic("abcdef", [6]);
    const segment = root.querySelector(".rf-inline-mark-segment") as HTMLElement;
    segment.textContent = "";
    const before = document.createTextNode("ab");
    const highlight = document.createElement("span");
    highlight.className = "rf-inline-mark-selection";
    highlight.textContent = "cd";
    const after = document.createTextNode("ef");
    segment.append(before, highlight, after);
    const inner = highlight.firstChild as Text;
    window.getSelection()!.setBaseAndExtent(before, 1, inner, 2);
    expect(selectionRangeInElement(root)).toEqual({ start: 1, end: 4 });
  });

  it("returns null for collapsed, outside or partially-outside selections", () => {
    const root = buildStatic("abcdef", [3, 3]);
    const first = textNodeOf(root, 0);
    window.getSelection()!.setBaseAndExtent(first, 2, first, 2);
    expect(selectionRangeInElement(root)).toBeNull();

    const outside = document.createElement("p");
    outside.textContent = "outside";
    document.body.appendChild(outside);
    const outsideNode = outside.firstChild as Text;
    window.getSelection()!.setBaseAndExtent(outsideNode, 0, outsideNode, 3);
    expect(selectionRangeInElement(root)).toBeNull();

    window.getSelection()!.setBaseAndExtent(first, 0, outsideNode, 3);
    expect(selectionRangeInElement(root)).toBeNull();
  });

  it("returns null for an unconnected block", () => {
    const root = buildStatic("abcdef", [3, 3]);
    const node = textNodeOf(root, 0);
    window.getSelection()!.setBaseAndExtent(node, 0, node, 2);
    root.remove();
    expect(selectionRangeInElement(root)).toBeNull();
  });
});

describe("helpers", () => {
  it("sameInlineRange compares by value and treats null / undefined alike", () => {
    expect(sameInlineRange(null, undefined)).toBe(true);
    expect(sameInlineRange({ start: 1, end: 2 }, { start: 1, end: 2 })).toBe(true);
    expect(sameInlineRange({ start: 1, end: 2 }, { start: 1, end: 3 })).toBe(false);
    expect(sameInlineRange({ start: 1, end: 2 }, null)).toBe(false);
  });

  it("recognises toolbar / popup layers but not ordinary content", () => {
    const toolbar = document.createElement("div");
    toolbar.className = "resume-typography-inline";
    const button = document.createElement("button");
    toolbar.appendChild(button);
    document.body.appendChild(toolbar);
    expect(isInlineMarkToolbarLayer(button)).toBe(true);

    const dropdown = document.createElement("div");
    dropdown.className = "ant-dropdown";
    const item = document.createElement("span");
    dropdown.appendChild(item);
    document.body.appendChild(dropdown);
    expect(isInlineMarkToolbarLayer(item)).toBe(true);

    const colorPopup = document.createElement("div");
    colorPopup.className = "ant-color-picker";
    document.body.appendChild(colorPopup);
    expect(isInlineMarkToolbarLayer(colorPopup)).toBe(true);

    const plain = document.createElement("div");
    plain.className = "document-item-editor";
    document.body.appendChild(plain);
    expect(isInlineMarkToolbarLayer(plain)).toBe(false);
    expect(isInlineMarkToolbarLayer(null)).toBe(false);
  });
});
