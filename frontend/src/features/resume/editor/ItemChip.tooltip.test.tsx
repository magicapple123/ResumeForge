// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-006（推翻 I-14 的悬停气泡）：中栏字段 chip **悬停/聚焦不弹全文**，改由双击 / F2 展开
 * 字段编辑器查看并编辑完整值。
 *
 * 用真实 `DocumentEditor` 渲染（与 `DocumentEditor.chipLabels.test.tsx` 同一套夹具）：
 * 单独测 `ItemChip` 要自己拼 drag / chipMenu / factSource 四个 context，测出来的东西
 * 反而可能不是线上那一份。
 *
 * jsdom 里量不到"省略号是否真的出现了"（没有布局），所以钉的是行为本身：
 * - 值节点不挂原生 `title`，chip 外层没有 antd Tooltip；hover（>0.25s）与 focus 后都没有
 *   任何 `.ant-tooltip-container` / `[role="tooltip"]`；
 * - 页眉 chip（`HeaderChip`）同样不弹；
 * - 双击主按钮 / 键盘 F2 展开编辑器，完整值（`LONG_VALUE`）出现在编辑器里；
 * - 空值上悬停/聚焦也不弹任何气泡。
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { entry, fieldItem, makeDocument, section } from "../document/documentFixtures";
import DocumentEditor from "./DocumentEditor";

const LONG_VALUE = "机器学习；深度学习基础；自然语言处理；大模型应用实践";

afterEach(cleanup);

function renderChip(value = LONG_VALUE) {
  const document = makeDocument({
    sections: [
      section({
        entries: [
          entry({
            id: "ob_entry001",
            items: [
              fieldItem({
                id: "ob_item0001",
                key: "custom:ob_skill0001",
                label: "",
                value,
                placement: "title",
              }),
            ],
          }),
        ],
      }),
    ],
  });
  const view = render(
    <DocumentEditor document={document} onChange={vi.fn()} onSelectPath={vi.fn()} />,
  );
  fireEvent.click(screen.getByRole("tab", { name: t("editor.section.education") }));
  // `.document-chip` 本身（外面的 `.document-chip-slot` 也带同一个 data-document-path）。
  const chip = view.container.querySelector(
    '.document-chip[data-document-path="education.ob_entry001.ob_item0001"]',
  ) as HTMLElement;
  const button = chip.querySelector(".document-chip-main") as HTMLButtonElement;
  const valueSpan = chip.querySelector(".document-chip-value") as HTMLElement;
  return { view, chip, button, valueSpan };
}

function expectNoBubble() {
  expect(document.querySelector(".ant-tooltip-container")).toBeNull();
  expect(document.querySelector(".ant-tooltip")).toBeNull();
  expect(document.querySelectorAll('[role="tooltip"]')).toHaveLength(0);
}

/** 等过 antd Tooltip 的 hover 延迟（0.25s），确保"延迟后也没弹"而不只是"还没来得及弹"。 */
async function waitPastHoverDelay() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 350));
  });
}

/** 展开后的字段编辑器里能否读到完整值（输入框/文本域或静态文本）。 */
function editorText(container: HTMLElement): string {
  const editor = container.querySelector(".document-item-editor") as HTMLElement | null;
  if (!editor) return "";
  const fields = Array.from(
    editor.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
  );
  return [fields.map((field) => field.value).join("\n"), editor.textContent ?? ""].join("\n");
}

describe("chip 悬停不弹全文（ISSUE-006）", () => {
  it("值节点无原生 title、chip 外层没有 antd Tooltip 包裹", () => {
    const { chip, button, valueSpan } = renderChip();
    expect(valueSpan.getAttribute("title")).toBeNull();
    expect(button.getAttribute("title")).toBeNull();
    expect(chip.getAttribute("title")).toBeNull();
    expect(chip.querySelector(".ant-tooltip")).toBeNull();
    // 无障碍不降级：group 的 aria-label 与按钮文本仍带完整 label + value（读屏可读全文）。
    expect(chip.getAttribute("aria-label")).toContain(LONG_VALUE);
    expect(button.textContent).toContain(LONG_VALUE);
  });

  it("hover（超过 0.25s 延迟）后不出现任何气泡", async () => {
    const { chip, button, valueSpan } = renderChip();
    fireEvent.mouseEnter(chip);
    fireEvent.mouseOver(button);
    fireEvent.mouseEnter(button);
    fireEvent.mouseEnter(valueSpan);
    await waitPastHoverDelay();
    expectNoBubble();
    // 悬停期间也不许偷偷补上原生 title（原生气泡同样算"悬停弹全文"）。
    expect(valueSpan.getAttribute("title")).toBeNull();
  });

  it("聚焦 chip 按钮后不出现任何气泡", async () => {
    const { button, valueSpan } = renderChip();
    // 真 focus() 才会派发 React 认的 focusin（fireEvent.focus 只派发不冒泡的 focus）。
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
    await waitPastHoverDelay();
    expectNoBubble();
    expect(valueSpan.getAttribute("title")).toBeNull();
  });

  it("空值 chip：悬停/聚焦也不弹气泡", async () => {
    const { chip, button, valueSpan } = renderChip("");
    fireEvent.mouseEnter(chip);
    fireEvent.mouseEnter(button);
    fireEvent.mouseEnter(valueSpan);
    act(() => button.focus());
    await waitPastHoverDelay();
    expectNoBubble();
    expect(valueSpan.getAttribute("title")).toBeNull();
    expect(chip.getAttribute("aria-label")).toBe(t("document.field.unnamed"));
  });

  it("页眉 chip（HeaderChip）的值节点同样没有 title，hover 不弹气泡", async () => {
    const document = makeDocument();
    const { container } = render(
      <DocumentEditor document={document} onChange={vi.fn()} onSelectPath={vi.fn()} />,
    );
    const headerChip = container.querySelector(".document-chip-header") as HTMLElement;
    expect(headerChip).not.toBeNull();
    const valueSpan = headerChip.querySelector(".document-chip-value") as HTMLElement;
    expect(valueSpan.getAttribute("title")).toBeNull();
    fireEvent.mouseEnter(valueSpan);
    fireEvent.mouseEnter(headerChip);
    await waitPastHoverDelay();
    expectNoBubble();
    expect(valueSpan.getAttribute("title")).toBeNull();
  });

  it("双击主按钮（真实双击序列）展开字段编辑器并展示完整值", () => {
    const { view, button } = renderChip();
    expect(view.container.querySelector(".document-item-editor")).toBeNull();

    fireEvent.click(button, { detail: 1 });
    fireEvent.click(button, { detail: 2 });
    fireEvent.doubleClick(button); // 真实浏览器会补这一发，只该生效一次

    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(view.container.querySelector(".document-item-editor")).not.toBeNull();
    expect(editorText(view.container)).toContain(LONG_VALUE);
  });

  it("键盘 F2 展开字段编辑器并展示完整值", () => {
    const { view, button } = renderChip();
    act(() => button.focus());
    fireEvent.keyDown(button, { key: "F2" });
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(view.container.querySelector(".document-item-editor")).not.toBeNull();
    expect(editorText(view.container)).toContain(LONG_VALUE);
  });
});
