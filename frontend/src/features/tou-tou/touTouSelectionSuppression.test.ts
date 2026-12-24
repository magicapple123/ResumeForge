// SPDX-License-Identifier: Apache-2.0
/**
 * 划词条抑制纯函数单测（ISSUE-004）：选区签名读写/比对、恢复判定闸门。
 * 组件级抑制/恢复时序见 TouTouSelectionMenu.suppression.test.tsx。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isRecoverableClose,
  readSelectionSignature,
  sameSelectionSignature,
  type SelectionSignature,
} from "./touTouSelectionSuppression";

afterEach(() => {
  document.querySelectorAll("input, textarea, p").forEach((node) => node.remove());
  vi.restoreAllMocks();
});

function stubWindowSelection(text: string, anchor: Node) {
  const selection = {
    anchorNode: anchor,
    focusNode: anchor,
    isCollapsed: false,
    rangeCount: 1,
    toString: () => text,
    getRangeAt: () => ({}) as unknown as Range,
  } as unknown as Selection;
  vi.spyOn(window, "getSelection").mockReturnValue(selection);
}

describe("readSelectionSignature", () => {
  it("窗口选区：节点 + 文本一致即同签名", () => {
    const paragraph = document.createElement("p");
    paragraph.textContent = "你好世界";
    document.body.appendChild(paragraph);
    const anchor = paragraph.firstChild as Text;
    stubWindowSelection("你好", anchor);

    const first = readSelectionSignature(window);
    expect(first).not.toBeNull();
    expect(first?.kind).toBe("window");
    expect(first?.text).toBe("你好");

    stubWindowSelection("你好", anchor);
    const second = readSelectionSignature(window);
    expect(sameSelectionSignature(first, second)).toBe(true);
  });

  it("窗口选区：换了一段文本（节点相同）签名不同", () => {
    const paragraph = document.createElement("p");
    paragraph.textContent = "你好世界";
    document.body.appendChild(paragraph);
    const anchor = paragraph.firstChild as Text;
    stubWindowSelection("你好", anchor);
    const first = readSelectionSignature(window);

    stubWindowSelection("世界", anchor);
    const second = readSelectionSignature(window);
    expect(sameSelectionSignature(first, second)).toBe(false);
  });

  it("控件选区：按元素 + 起止 + 文本签名", () => {
    const textarea = document.createElement("textarea");
    textarea.value = "负责订单服务";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.setSelectionRange(0, 6);

    const first = readSelectionSignature(window);
    expect(first?.kind).toBe("control");
    expect(first?.start).toBe(0);
    expect(first?.end).toBe(6);

    textarea.setSelectionRange(0, 4);
    const second = readSelectionSignature(window);
    expect(sameSelectionSignature(first, second)).toBe(false);
  });

  it("折叠 / 空文本选区返回 null", () => {
    const textarea = document.createElement("textarea");
    textarea.value = "abc";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.setSelectionRange(1, 1);
    expect(readSelectionSignature(window)).toBeNull();

    stubWindowSelection("   ", document.createElement("p"));
    expect(readSelectionSignature(window)).toBeNull();
  });
});

describe("isRecoverableClose", () => {
  const entered: SelectionSignature = {
    kind: "window",
    element: null,
    anchorNode: null,
    focusNode: null,
    start: 0,
    end: 0,
    text: "你好",
  };
  const current: SelectionSignature = entered;

  it("菜单 Esc、无剩余占用、选区未变 → 可恢复", () => {
    expect(
      isRecoverableClose({ token: "m", kind: "menu", reason: "escape" }, 0, current, entered),
    ).toBe(true);
  });

  it("非 escape 原因一律不可恢复", () => {
    for (const reason of [
      "action",
      "outside",
      "scroll",
      "resize",
      "blur",
      "wheel",
      "replaced",
      "close-button",
      "programmatic",
    ] as const) {
      expect(isRecoverableClose({ token: "m", kind: "menu", reason }, 0, current, entered)).toBe(
        false,
      );
    }
  });

  it("卡片 / 写作弹窗的 Esc 也不可恢复（不能被误当成菜单取消）", () => {
    expect(
      isRecoverableClose({ token: "c", kind: "ai-card", reason: "escape" }, 0, current, entered),
    ).toBe(false);
    expect(
      isRecoverableClose({ token: "w", kind: "writing", reason: "escape" }, 0, current, entered),
    ).toBe(false);
  });

  it("仍有其他占用时不可恢复", () => {
    expect(
      isRecoverableClose({ token: "m", kind: "menu", reason: "escape" }, 1, current, entered),
    ).toBe(false);
  });

  it("选区已变 / 已折叠不可恢复", () => {
    expect(
      isRecoverableClose(
        { token: "m", kind: "menu", reason: "escape" },
        0,
        { ...current, text: "世界" },
        entered,
      ),
    ).toBe(false);
    expect(
      isRecoverableClose({ token: "m", kind: "menu", reason: "escape" }, 0, null, entered),
    ).toBe(false);
    expect(
      isRecoverableClose({ token: "m", kind: "menu", reason: "escape" }, 0, current, null),
    ).toBe(false);
  });
});
