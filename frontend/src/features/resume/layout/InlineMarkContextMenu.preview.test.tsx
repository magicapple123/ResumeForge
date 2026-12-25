// SPDX-License-Identifier: Apache-2.0
/**
 * 静态预览块上的右键菜单（ISSUE-006）：
 *
 * ①预览块选字右键 → 菜单接管（复制 / 全选 / 加粗 / 字号 / 颜色 / 链接 / 清除 / AI 润色）；
 * ②复制原样保留首尾空白；③全选覆盖整块并上报选区；④AI 润色走 rich-preview 闭包写回；
 * ⑤串字段反证：A 字段聚焦选字后，在 B 预览块右键改样式，A 的值与 runs 不动。
 *
 * 子菜单（字号 / 颜色）标题的可访问名与可见文本在 antd rc-menu 下不一致，
 * 菜单项统一按 textContent 精确匹配（与划词菜单既有测试口径一致）。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import InlineMarkContextMenu from "./InlineMarkContextMenu";
import InlineMarkTextArea from "../editor/InlineMarkTextArea";
import {
  publishInlineFormatPreview,
  resetInlineFormatPreviewForTests,
} from "../editor/inlineFormatPreviewStore";
import {
  getActivePreviewField,
  getFocusedField,
  resetInlineMarkFieldsForTests,
} from "../editor/lastFocusedTextarea";
import type { RichValue } from "../inline/richRuns";
import { subscribeAiPolishIntent, type AiPolishIntentKind } from "../../ai-polish/aiPolishIntent";
import { resetOverlayPresenceForTests } from "../../context-menu/overlayPresenceStore";

const VALUE_B = "beta gamma";
// 整段加粗：选区外的样式在 AI 替换后仍保留，预览块不会因 runs 变空而退回文本域。
const RUNS_B = [
  { start: 0, end: 4, bold: true },
  { start: 4, end: 9, bold: true },
];

const intents: { kind: AiPolishIntentKind; target: NonNullable<unknown> }[] = [];
let unsubscribeIntents: (() => void) | null = null;

beforeEach(() => {
  intents.length = 0;
  resetOverlayPresenceForTests();
  resetInlineFormatPreviewForTests();
  resetInlineMarkFieldsForTests();
  unsubscribeIntents = subscribeAiPolishIntent((kind, intent) => {
    intents.push({ kind, target: intent.target });
  });
  act(() => publishInlineFormatPreview(true));
});

afterEach(() => {
  unsubscribeIntents?.();
  unsubscribeIntents = null;
  window.getSelection()?.removeAllRanges();
  cleanup();
  document.body.innerHTML = "";
  resetInlineFormatPreviewForTests();
  resetInlineMarkFieldsForTests();
  resetOverlayPresenceForTests();
  vi.restoreAllMocks();
});

function Harness() {
  const [a, setA] = useState<RichValue>({ text: "aaaa", runs: [] });
  const [b, setB] = useState<RichValue>({ text: VALUE_B, runs: RUNS_B });
  return (
    <AntdApp>
      <InlineMarkContextMenu onCommit={() => undefined}>
        <div className="document-item-editor" data-document-item-editor="p">
          <InlineMarkTextArea
            ariaLabel="field A"
            value={a.text}
            rich={{ runs: a.runs, onChange: setA }}
            onChange={() => undefined}
          />
          <InlineMarkTextArea
            ariaLabel="field B"
            value={b.text}
            rich={{ runs: b.runs, onChange: setB }}
            onChange={() => undefined}
          />
        </div>
      </InlineMarkContextMenu>
      <output data-testid="field-a">{JSON.stringify(a)}</output>
      <output data-testid="field-b">{JSON.stringify(b)}</output>
    </AntdApp>
  );
}

function staticBlock(container: HTMLElement): HTMLElement {
  const block = container.querySelector(".rf-inline-mark-static");
  if (!block) throw new Error("static preview block not rendered");
  return block as HTMLElement;
}

/** 在静态块里按纯文本下标选区（跨 segment 同既有预览测试）。 */
function selectInStatic(root: HTMLElement, start: number, end: number) {
  const segments = Array.from(root.querySelectorAll(".rf-inline-mark-segment"));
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

function rightClick(target: HTMLElement, clientX = 40, clientY = 20) {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
  target.dispatchEvent(event);
  return event;
}

function menuItem(label: string): HTMLElement | undefined {
  return screen.queryAllByRole("menuitem").find((li) => li.textContent === label);
}

async function openMenu(block: HTMLElement) {
  selectInStatic(block, 0, 4);
  const event = rightClick(block.firstChild as HTMLElement);
  expect(event.defaultPrevented).toBe(true);
  await screen.findByRole("menu");
}

describe("InlineMarkContextMenu · 静态预览块", () => {
  it("预览块选字右键：菜单列出复制 / 全选 / 格式项 / AI 润色，且不切回文本域", async () => {
    const { container } = render(<Harness />);
    const block = staticBlock(container);
    await openMenu(block);

    for (const label of [
      t("writing.contextMenu.copy"),
      t("writing.contextMenu.selectAll"),
      t("typography.inline.bold"),
      t("typography.inline.size"),
      t("typography.inline.color"),
      t("typography.inline.linkMenu"),
      t("typography.inline.clearMarks"),
      t("writing.contextMenu.aiPolish"),
    ]) {
      await waitFor(() => expect(menuItem(label)).toBeTruthy());
    }
    // 预览保持：静态块仍在，文本域没有为 B 挂载。
    expect(container.querySelector(".rf-inline-mark-static")).toBeTruthy();
  });

  it("复制：剪贴板收到未 trim 的选中文字", async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn(async (text: string) => written.push(text)) },
    });
    const { container } = render(<Harness />);
    const block = staticBlock(container);
    // 选中带尾空格的一段："ta g"（2..6）。
    selectInStatic(block, 2, 6);
    rightClick(block.firstChild as HTMLElement);
    await screen.findByRole("menu");

    fireEvent.click(menuItem(t("writing.contextMenu.copy"))!);
    await waitFor(() => expect(written).toEqual(["ta g"]));
  });

  it("全选：整块进入选区，并上报 0..长度 的预览选区", async () => {
    const { container } = render(<Harness />);
    const block = staticBlock(container);
    await openMenu(block);

    fireEvent.click(menuItem(t("writing.contextMenu.selectAll"))!);
    await waitFor(() => {
      expect(window.getSelection()?.toString()).toBe(VALUE_B);
    });
    const active = getActivePreviewField();
    expect(active?.range).toEqual({ start: 0, end: VALUE_B.length });
  });

  it("AI 润色：rich-preview 闭包回填，预览块仍在", async () => {
    const { container } = render(<Harness />);
    const block = staticBlock(container);
    await openMenu(block);

    fireEvent.click(menuItem(t("writing.contextMenu.aiPolish"))!);
    await waitFor(() => expect(intents).toHaveLength(1));
    const target = intents[0].target as {
      kind: string;
      start: number;
      end: number;
      text: string;
      replaceRich?: (next: string) => { ok: boolean; reason?: string };
    };
    expect(target.kind).toBe("rich-preview");
    expect(target.text).toBe("beta");

    const outcome = target.replaceRich?.("rewritten");
    expect(outcome).toEqual({ ok: true });
    await waitFor(() => {
      expect(screen.getByTestId("field-b").textContent).toContain("rewritten gamma");
    });
    // 原文已被改动（选区不再是 "beta"）：再次回填必须拒绝，不写坏。
    const stale = target.replaceRich?.("again");
    expect(stale).toEqual({ ok: false, reason: "no-selection" });
    expect(container.querySelector(".rf-inline-mark-static")).toBeTruthy();
  });

  it("串字段反证：A 聚焦选字后，B 预览块加粗只改 B，A 的值与 runs 不动", async () => {
    const { container } = render(<Harness />);
    const areaA = screen.getByRole("textbox", { name: "field A" }) as HTMLTextAreaElement;
    areaA.focus();
    areaA.setSelectionRange(0, 2);

    const block = staticBlock(container);
    await openMenu(block);

    fireEvent.click(menuItem(t("typography.inline.bold"))!);
    await waitFor(() => {
      // B 选区 0..4 的加粗被取消；选区外的样式保留，可见文字不变。
      const nextB = JSON.parse(screen.getByTestId("field-b").textContent!) as {
        text: string;
        runs: { start: number; end: number; bold?: boolean }[];
      };
      expect(nextB.text).toBe(VALUE_B);
      expect(nextB.runs).toEqual(expect.arrayContaining([{ start: 4, end: 9, bold: true }]));
    });
    // A 完全没动。
    expect(screen.getByTestId("field-a").textContent).toBe(
      JSON.stringify({ text: "aaaa", runs: [] }),
    );
    expect(getFocusedField()).toBe(areaA);
    // 全局预览选区没有被 A 抢走。
    expect(getActivePreviewField()?.element).toBe(block);
  });
});
