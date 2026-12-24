// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-002：行内右键菜单的滚动关闭口径。
 *
 * 从 `InlineMarkContextMenu.test.tsx` 拆出（该文件已贴近 500 行预算）：菜单内部列表滚动
 * 放行；文档级外部滚动才关闭，原因记 `scroll`（不是 `escape`，不参与划词条恢复）。
 */
import { App as AntdApp } from "antd";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InlineMarkContextMenu from "./InlineMarkContextMenu";
import { applyInlineEdit, resetInlineMarkFieldsForTests } from "../editor/lastFocusedTextarea";
import { registerInlineMarkField } from "../editor/useInlineMarkRange";
import {
  resetOverlayPresenceForTests,
  subscribeOverlay,
  type OverlayCloseEvent,
} from "../../context-menu/overlayPresenceStore";

function Harness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return (
    <AntdApp>
      <InlineMarkContextMenu
        onCommit={(next) =>
          applyInlineEdit({ text: next.text, start: next.selection.start, end: next.selection.end })
        }
      >
        <div>
          <input
            aria-label="字段值"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onFocus={registerInlineMarkField}
          />
        </div>
      </InlineMarkContextMenu>
    </AntdApp>
  );
}

function rightClick(target: HTMLElement) {
  target.dispatchEvent(
    new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 20 }),
  );
}

beforeEach(() => {
  resetOverlayPresenceForTests();
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  resetInlineMarkFieldsForTests();
  resetOverlayPresenceForTests();
  vi.restoreAllMocks();
});

describe("行内菜单滚动关闭", () => {
  it("菜单内部滚动不关；外部滚动关闭且原因不是 escape", async () => {
    const closeEvents: OverlayCloseEvent[] = [];
    const unsubscribe = subscribeOverlay((event) => event && closeEvents.push(event));

    render(<Harness initial="abcdef" />);
    const input = screen.getByRole("textbox", { name: "字段值" }) as HTMLInputElement;
    input.focus();
    input.setSelectionRange(2, 4);
    rightClick(input);
    const menu = await screen.findByRole("menu");

    // 菜单内部列表滚动：放行，菜单仍在。
    menu.dispatchEvent(new Event("scroll", { bubbles: true }));
    await waitFor(() => expect(document.querySelector(".rf-inline-mark-mask")).not.toBeNull());

    // 文档级外部滚动：关闭，原因记为 scroll（不是 escape，不参与划词条恢复）。
    document.dispatchEvent(new Event("scroll", { bubbles: true }));
    await waitFor(() => expect(document.querySelector(".rf-inline-mark-mask")).toBeNull());
    await waitFor(() => expect(closeEvents).toHaveLength(1));
    expect(closeEvents[0].reason).toBe("scroll");
    unsubscribe();
  });
});
