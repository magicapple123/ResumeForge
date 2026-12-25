// SPDX-License-Identifier: Apache-2.0
/**
 * 编辑器内右键放行（ISSUE-006）：展开中的字段编辑器容器内部，右键必须把原生菜单
 * 让位给 `InlineMarkContextMenu`——chip 菜单不得接管，也不得 `preventDefault`。
 */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ResumeDocument } from "../../../types/resumeDocument";
import { useEditorChipMenu } from "./useEditorChipMenu";

function contextMenuEvent(target: HTMLElement) {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: 40,
    clientY: 20,
  });
  target.dispatchEvent(event);
  return event;
}

const STUB_DOCUMENT = {} as ResumeDocument;

describe("useEditorChipMenu · 编辑器内右键放行", () => {
  it("编辑器容器内的 chip 右键：不弹 chip 菜单，也不拦截原生菜单", () => {
    const onChange = vi.fn();
    const onNotice = vi.fn();
    const onOverlayOpen = vi.fn();
    const { result } = renderHook(() =>
      useEditorChipMenu({
        document: STUB_DOCUMENT,
        readOnly: false,
        onChange,
        onNotice,
        onOverlayOpen,
      }),
    );

    const editor = document.createElement("div");
    editor.setAttribute("data-document-item-editor", "p");
    const chip = document.createElement("div");
    chip.setAttribute("data-document-path", "items.e1.title");
    editor.appendChild(chip);
    document.body.appendChild(editor);

    let prevented = false;
    act(() => {
      const event = contextMenuEvent(chip);
      prevented = event.defaultPrevented;
      result.current.handleContextMenu(event as never);
    });

    expect(prevented).toBe(false);
    expect(result.current.chipMenu).toBeNull();

    document.body.removeChild(editor);
  });

  it("页眉编辑器容器内的 chip 右键同样放行", () => {
    const onChange = vi.fn();
    const onNotice = vi.fn();
    const onOverlayOpen = vi.fn();
    const { result } = renderHook(() =>
      useEditorChipMenu({
        document: STUB_DOCUMENT,
        readOnly: false,
        onChange,
        onNotice,
        onOverlayOpen,
      }),
    );

    const headerEditor = document.createElement("div");
    headerEditor.classList.add("document-header-editor");
    const chip = document.createElement("div");
    chip.setAttribute("data-document-path", "header.name");
    headerEditor.appendChild(chip);
    document.body.appendChild(headerEditor);

    let prevented = false;
    act(() => {
      const event = contextMenuEvent(chip);
      prevented = event.defaultPrevented;
      result.current.handleContextMenu(event as never);
    });

    expect(prevented).toBe(false);
    expect(result.current.chipMenu).toBeNull();

    document.body.removeChild(headerEditor);
  });
});
