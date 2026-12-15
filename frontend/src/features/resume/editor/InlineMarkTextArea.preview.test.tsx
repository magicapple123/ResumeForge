// SPDX-License-Identifier: Apache-2.0
/**
 * 显示模型（ISSUE-007：预览优先混合方案）+ 选区链路（ISSUE-010 / ISSUE-008）。
 *
 * | 开关 | 字段状态 | 渲染 |
 * |---|---|---|
 * | 关 | 任意 | 文本域 |
 * | 开 | 无格式（runs 为空） | 文本域 |
 * | 开 | 有格式 + 常态 / 开关由关变开 / 格式提交后 | 静态富文本块 |
 * | 开 | 有格式 + 点击静态块 / 聚焦文本域 | 文本域（点静态块把光标落到点击处） |
 *
 * 另一条关键性质：**失焦 ≠ 离开字段**——点「加粗 / 字号 / 位置下拉 / 弹出层」时文本域会先
 * blur，焦点仍在同一条目编辑器或工具条弹出层里就保持编辑态与选区高亮；真正点画布 / 别的
 * 字段才清高亮并回到预览。
 */
import { App as AntdApp } from "antd";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import InlineMarkButtons from "../layout/InlineMarkButtons";
import InlineMarkTextArea from "./InlineMarkTextArea";
import { ENTER_EDIT_DELAY_MS } from "./InlineMarkStatic";
import {
  publishInlineFormatPreview,
  resetInlineFormatPreviewForTests,
} from "./inlineFormatPreviewStore";
import {
  applyInlineEdit,
  getFocusedField,
  resetInlineMarkFieldsForTests,
} from "./lastFocusedTextarea";
import type { RichValue } from "../inline/richRuns";

// 测试夹具一律用 ASCII：`cjkRatchet` 只许存量中文下降，新增测试断言不得引入中文。
const VALUE = "alpha beta";
const RUNS = [{ start: 0, end: 2, bold: true, size: 1.5 }];

beforeEach(() => {
  resetInlineFormatPreviewForTests();
  resetInlineMarkFieldsForTests();
});

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  cleanup();
  document.body.innerHTML = "";
  resetInlineFormatPreviewForTests();
  resetInlineMarkFieldsForTests();
});

function RichHarness({
  initial = { text: VALUE, runs: RUNS as RichValue["runs"] },
}: {
  initial?: RichValue;
}) {
  const [value, setValue] = useState(initial);
  return (
    <AntdApp>
      <div className="document-item-editor" data-document-item-editor="p">
        <InlineMarkTextArea
          ariaLabel="field value"
          value={value.text}
          rich={{ runs: value.runs, onChange: setValue }}
          onChange={() => undefined}
        />
        {/* 同一个条目编辑器里的"工具条按钮"：blur 落到它上面时不能切预览。 */}
        <button type="button">bold</button>
        <InlineMarkButtons getTarget={getFocusedField} onCommit={() => undefined} />
      </div>
      <button type="button">outside</button>
      <output data-testid="runs">{JSON.stringify(value.runs)}</output>
    </AntdApp>
  );
}

function LegacyHarness() {
  const [value, setValue] = useState("abcdef");
  return (
    <AntdApp>
      <div className="document-item-editor">
        <InlineMarkTextArea ariaLabel="field value" value={value} onChange={setValue} />
      </div>
    </AntdApp>
  );
}

/** 等 blur 后那一拍 `setTimeout(0)` 跑完。 */
async function flushBlur() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
}

function enablePreview() {
  act(() => publishInlineFormatPreview(true));
}

function staticBlock(container: HTMLElement): HTMLElement | null {
  return container.querySelector(".rf-inline-mark-static");
}

function highlightText(container: HTMLElement): string {
  return Array.from(container.querySelectorAll(".rf-inline-mark-selection"))
    .map((node) => node.textContent ?? "")
    .join("");
}

/** 在静态块里按纯文本下标选区（跨 segment）。 */
function selectInStatic(block: HTMLElement, start: number, end: number) {
  const segments = Array.from(block.querySelectorAll(".rf-inline-mark-segment"));
  const textNodes = segments.map((segment) => segment.firstChild as Text);
  let cursor = 0;
  let startNode: Text | null = null;
  let startOffset = 0;
  let endNode: Text | null = null;
  let endOffset = 0;
  for (const node of textNodes) {
    const length = node.length;
    if (startNode === null && start <= cursor + length) {
      startNode = node;
      startOffset = start - cursor;
    }
    if (startNode !== null && endNode === null && end <= cursor + length) {
      endNode = node;
      endOffset = end - cursor;
    }
    cursor += length;
  }
  if (!startNode || !endNode) throw new Error("selection out of range");
  window.getSelection()!.setBaseAndExtent(startNode, startOffset, endNode, endOffset);
}

/** 从预览态点静态块进入编辑态（等过双击判定延迟）。 */
async function enterEditFromPreview(container: HTMLElement) {
  const block = staticBlock(container);
  if (!block) throw new Error("static preview not rendered");
  fireEvent.click(block, { clientX: 4, clientY: 4, detail: 1 });
  await waitFor(() => expect(container.querySelector("textarea")).toBeTruthy(), {
    timeout: ENTER_EDIT_DELAY_MS + 800,
  });
  return container.querySelector("textarea") as HTMLTextAreaElement;
}

describe("InlineMarkTextArea · 显示模型", () => {
  it("开关关：无论聚焦与否都是文本域，没有静态块", async () => {
    const { container } = render(<RichHarness />);
    const textarea = screen.getByRole("textbox", { name: "field value" }) as HTMLTextAreaElement;
    expect(textarea.tagName).toBe("TEXTAREA");
    textarea.focus();
    textarea.blur();
    await flushBlur();
    expect(staticBlock(container)).toBeNull();
  });

  it("开关开 + 有格式 → 初始即静态预览（不再等失焦）", () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const block = staticBlock(container);
    expect(block).toBeTruthy();
    expect(container.querySelector("textarea")).toBeNull();
    // 静态块里是纯文本（标记不露出来）。
    expect(block?.textContent).toBe(VALUE);
    const box = screen.getByRole("textbox", { name: /field value/ });
    expect(box.getAttribute("role")).toBe("textbox");
    expect(box.getAttribute("aria-readonly")).toBe("true");
  });

  it("开关开 + 无格式（runs 为空）→ 仍是文本域（不制造多余点击）", async () => {
    enablePreview();
    const { container } = render(<RichHarness initial={{ text: VALUE, runs: [] }} />);
    const textarea = screen.getByRole("textbox", { name: "field value" }) as HTMLTextAreaElement;
    expect(textarea.tagName).toBe("TEXTAREA");
    textarea.focus();
    (screen.getByText("outside") as HTMLElement).focus();
    fireEvent.blur(textarea);
    await flushBlur();
    expect(staticBlock(container)).toBeNull();
  });

  it("点静态块回到编辑态，光标落在末尾（jsdom 无 caretRangeFromPoint 的兜底）", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const textarea = await enterEditFromPreview(container);
    expect(staticBlock(container)).toBeNull();
    expect(textarea.selectionStart).toBe(VALUE.length);
    expect(textarea.selectionEnd).toBe(VALUE.length);
    expect(document.activeElement).toBe(textarea);
  });

  it("静态块也走无障碍名（切换形态后仍是同一个控件）", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const block = screen.getByRole("textbox", { name: /field value/ });
    expect(block.className).toContain("rf-inline-mark-static");
    const textarea = await enterEditFromPreview(container);
    expect(screen.getByRole("textbox", { name: "field value" })).toBe(textarea);
  });

  it("开关从关变开立即切到预览（即使此前正在编辑）", () => {
    const { container } = render(<RichHarness />);
    const textarea = screen.getByRole("textbox", { name: "field value" }) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(0, 4);
    fireEvent.select(textarea);
    expect(staticBlock(container)).toBeNull();
    enablePreview();
    expect(staticBlock(container)).toBeTruthy();
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("失焦到同条目工具条 / 弹出层保留编辑态与选区高亮；点外部回预览并清高亮", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const textarea = await enterEditFromPreview(container);
    textarea.focus();
    textarea.setSelectionRange(0, 4);
    fireEvent.select(textarea);
    expect(highlightText(container)).toBe(VALUE.slice(0, 4));

    // 焦点移到同一个条目编辑器里的普通按钮：仍是文本域，高亮仍在。
    (screen.getByText("bold") as HTMLElement).focus();
    fireEvent.blur(textarea);
    await flushBlur();
    expect(staticBlock(container)).toBeNull();
    expect(highlightText(container)).toBe(VALUE.slice(0, 4));

    // 焦点移到工具条弹出层（antd portal）：同样保留。
    const dropdown = document.createElement("div");
    dropdown.className = "ant-dropdown";
    const popupButton = document.createElement("button");
    dropdown.appendChild(popupButton);
    document.body.appendChild(dropdown);
    popupButton.focus();
    fireEvent.blur(textarea);
    await flushBlur();
    expect(staticBlock(container)).toBeNull();
    expect(highlightText(container)).toBe(VALUE.slice(0, 4));

    // 点在条目编辑器外：清选区高亮并回到静态预览。
    fireEvent.mouseDown(screen.getByText("outside"));
    expect(staticBlock(container)).toBeTruthy();
    expect(highlightText(container)).toBe("");
    dropdown.remove();
  });

  it("格式提交后立即回预览并保留刚提交的选区高亮（不抢焦点回文本域）", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const textarea = await enterEditFromPreview(container);
    textarea.focus();
    textarea.setSelectionRange(3, 7);
    fireEvent.select(textarea);

    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));

    await waitFor(() =>
      expect(screen.getByTestId("runs").textContent).toBe(
        JSON.stringify([...RUNS, { start: 3, end: 7, bold: true }]),
      ),
    );
    // 立即回预览（不需要 blur），新格式直接可见，刚提交的选区继续高亮。
    expect(container.querySelector("textarea")).toBeNull();
    expect(staticBlock(container)).toBeTruthy();
    expect(highlightText(container)).toBe(VALUE.slice(3, 7));
    const boldSegment = Array.from(container.querySelectorAll(".rf-inline-mark-segment")).find(
      (node) => node.textContent === VALUE.slice(3, 7),
    );
    expect(boldSegment?.className).toContain("rf-inline-mark-bold");
  });
});

describe("InlineMarkTextArea · 选区链路（010 / 008 / 007）", () => {
  it("聚焦期间 selectionchange 也会同步遮罩层选区（不依赖 onSelect/onMouseUp）", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const textarea = await enterEditFromPreview(container);
    textarea.focus();
    textarea.setSelectionRange(1, 5);
    document.dispatchEvent(new Event("selectionchange"));
    await waitFor(() => expect(highlightText(container)).toBe(VALUE.slice(1, 5)));
  });

  it("文本域阻止原生 dragstart（已选文字不会被拖走重排）", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const textarea = await enterEditFromPreview(container);
    const event = createEvent.dragStart(textarea);
    fireEvent(textarea, event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("预览块里选字点加粗直接写 rich.runs（不报 noTarget）并保留选区高亮", async () => {
    enablePreview();
    const { container } = render(<RichHarness />);
    const block = staticBlock(container)!;
    selectInStatic(block, 1, 6);
    document.dispatchEvent(new Event("selectionchange"));
    fireEvent.mouseUp(block);

    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));

    await waitFor(() =>
      expect(screen.getByTestId("runs").textContent).toBe(
        JSON.stringify([
          { start: 0, end: 2, bold: true, size: 1.5 },
          { start: 2, end: 6, bold: true },
        ]),
      ),
    );
    expect(screen.queryByText(t("typography.inline.noTarget"))).toBeNull();
    // 仍是预览态，且重渲染后高亮按刚提交的范围保留。
    expect(container.querySelector("textarea")).toBeNull();
    expect(highlightText(container)).toBe(VALUE.slice(1, 6));
  });

  it("预览块无选区时点加粗提示先选文字而不是 noTarget", () => {
    enablePreview();
    render(<RichHarness />);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));
    // noTarget is a hard failure; a mounted preview block must never produce it.
    expect(screen.queryByText(t("typography.inline.noTarget"))).toBeNull();
  });

  it("applyInlineEdit 恢复 setSelectionRange 后重新同步遮罩选区", async () => {
    const { container } = render(<LegacyHarness />);
    const textarea = screen.getByRole("textbox", { name: "field value" }) as HTMLTextAreaElement;
    textarea.focus();
    textarea.setSelectionRange(2, 4);
    applyInlineEdit({ text: "ab**cd**ef", start: 4, end: 6 });
    await waitFor(() => expect(textarea.value).toBe("ab**cd**ef"));
    await waitFor(() => expect(highlightText(container)).toBe("cd"));
  });
});
