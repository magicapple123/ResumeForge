// SPDX-License-Identifier: Apache-2.0
/**
 * 字符级格式工具条（W07 / R-11 / F22）：加粗 / 字号菜单 / 颜色 / 链接。
 *
 * 守六件事：①按输入框选区插入成对标记并回传新选区；②空选区/无目标/非法 URL
 * 都给出 t() 提示且**不写回**（不制造空改动）；③字号走菜单（F22：不再固定 0.9），
 * 100% 档是"清除"；④按钮是受控禁用（宿主保存中/只读时一致置灰）；
 * ⑤**选区降级**：实时选区为空时用宿主记住的最近一次非空选区，链接在没有选区时
 * 按"光标处插入、URL 当链接文字"处理；⑥强调色控件存在且可禁用（取色面板本身由
 * `inlineMarks` 的纯规则测试覆盖：rgba → hex）。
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
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import type { InlineRange } from "./inlineMarks";
import InlineMarkButtons, { type InlineMarkCommit } from "./InlineMarkButtons";
import {
  registerPreviewField,
  resetInlineMarkFieldsForTests,
  setPreviewFieldRange,
} from "../editor/lastFocusedTextarea";
import type { RichValue } from "../inline/richRuns";

interface HarnessProps {
  initial?: string;
  noTarget?: boolean;
  disabled?: boolean;
  /** 宿主"记住的最近一次非空选区"（模拟 `useInlineMarkRange` 的 getRange）。 */
  remembered?: InlineRange | null;
  onCommit?: (next: InlineMarkCommit) => void;
}

/** 最小宿主：真实 textarea + "最近聚焦的输入框"读取器（与 shell 的接法同型）。 */
function Harness({
  initial = "abcdef",
  noTarget = false,
  disabled,
  remembered = null,
  onCommit = vi.fn(),
}: HarnessProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <AntdApp>
      <textarea ref={ref} defaultValue={initial} aria-label="draft" />
      <InlineMarkButtons
        getTarget={() => (noTarget ? null : ref.current)}
        getRememberedRange={() => remembered}
        onCommit={onCommit}
        disabled={disabled}
      />
    </AntdApp>
  );
}

function select(container: HTMLElement, start: number, end: number) {
  const textarea = container.querySelector("textarea");
  if (!textarea) throw new Error("textarea missing");
  textarea.focus();
  textarea.setSelectionRange(start, end);
  return textarea;
}

function renderHarness(props: HarnessProps = {}) {
  const onCommit = vi.fn();
  const view = render(<Harness {...props} onCommit={onCommit} />);
  return { ...view, onCommit };
}

/** 打开字号菜单并点某一档（菜单渲染在 body 的弹层里）。 */
function pickSize(step: string) {
  fireEvent.click(screen.getByRole("button", { name: t("typography.inline.sizeAria") }));
  fireEvent.click(screen.getByText(step));
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  resetInlineMarkFieldsForTests();
  vi.restoreAllMocks();
});

describe("InlineMarkButtons", () => {
  it("选中文字点加粗：成对插入 ** 并回传新选区", () => {
    const { container, onCommit } = renderHarness();
    select(container, 2, 4);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));
    expect(onCommit).toHaveBeenCalledWith({ text: "ab**cd**ef", selection: { start: 4, end: 6 } });
  });

  it("F22：字号从菜单选档，写进对应系数（不再是固定 0.9）", () => {
    const { container, onCommit } = renderHarness();
    select(container, 2, 4);
    pickSize("110%");
    expect(onCommit).toHaveBeenCalledWith({
      text: "ab{@size=1.1}cd{@}ef",
      selection: { start: 13, end: 15 },
    });

    onCommit.mockClear();
    select(container, 0, 2);
    pickSize("125%");
    expect(onCommit).toHaveBeenCalledWith({
      text: "{@size=1.25}ab{@}cdef",
      selection: { start: 12, end: 14 },
    });
  });

  it("F22：100% 档是「清除字号」，把选区上的字号去掉", () => {
    const { container, onCommit } = renderHarness({ initial: "ab{@size=1.1}cd{@}ef" });
    select(container, 13, 15);
    pickSize(t("typography.inline.sizeClear"));
    expect(onCommit).toHaveBeenCalledWith({
      text: "abcdef",
      selection: { start: 2, end: 4 },
    });
  });

  // #5d：斜体按钮已整体移除（工具区只有加粗 / 字号 / 颜色 / 链接）。

  it("颜色控件存在（取色面板的值由纯规则测试覆盖）", () => {
    renderHarness();
    expect(screen.getByLabelText(t("typography.inline.color"))).toBeInTheDocument();
  });

  // DF-5：颜色按钮是中性图标，不再是"恒显红块"的默认取色触发器。
  it("DF-5：颜色按钮用中性图标，工具条上不出现色块", () => {
    renderHarness();
    const button = screen.getByRole("button", { name: t("typography.inline.color") });
    expect(button.className).toContain("ant-btn-text");
    expect(button.querySelector("svg")).toBeTruthy();
    // 默认触发器（带色块的那个）不应再出现。
    expect(document.querySelector(".ant-color-picker-trigger")).toBeNull();
    const toolbar = button.closest(".resume-typography-inline") as HTMLElement;
    expect(toolbar.querySelector('[style*="background"]')).toBeNull();
  });

  it("链接：输入合法地址后插入 [label](url)", () => {
    const { container, onCommit } = renderHarness();
    select(container, 2, 4);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkAria") }));
    const input = screen.getByRole("textbox", { name: t("typography.inline.linkPlaceholder") });
    fireEvent.change(input, { target: { value: "https://x.dev/a" } });
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkApply") }));
    expect(onCommit).toHaveBeenCalledWith({
      text: "ab[cd](https://x.dev/a)ef",
      selection: { start: 2, end: 23 },
    });
  });

  it("非法链接不写回，只提示要用 http(s)", async () => {
    const { container, onCommit } = renderHarness();
    select(container, 2, 4);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkAria") }));
    fireEvent.change(
      screen.getByRole("textbox", { name: t("typography.inline.linkPlaceholder") }),
      {
        target: { value: "javascript:alert(1)" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkApply") }));
    expect(await screen.findByText(t("typography.inline.invalidUrl"))).toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("空选区给提示、不写回", async () => {
    const { container, onCommit } = renderHarness();
    select(container, 3, 3);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));
    expect(await screen.findByText(t("typography.inline.selectFirst"))).toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("没有可编辑目标时给提示、不写回", async () => {
    const { onCommit } = renderHarness({ noTarget: true });
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));
    expect(await screen.findByText(t("typography.inline.noTarget"))).toBeInTheDocument();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("实时选区已被折叠时，用宿主记住的选区插入链接", () => {
    // 用户确实选过 2–4，但点图标那一拍选区被折叠成 5/5（浏览器把选区收掉了）。
    const { container, onCommit } = renderHarness({ remembered: { start: 2, end: 4 } });
    select(container, 5, 5);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkAria") }));
    fireEvent.change(
      screen.getByRole("textbox", { name: t("typography.inline.linkPlaceholder") }),
      {
        target: { value: "https://x.dev/a" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkApply") }));
    expect(onCommit).toHaveBeenCalledWith({
      text: "ab[cd](https://x.dev/a)ef",
      selection: { start: 2, end: 23 },
    });
  });

  it("实时选区为空时，加粗也能用记住的选区", () => {
    const { container, onCommit } = renderHarness({ remembered: { start: 2, end: 4 } });
    select(container, 0, 0);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.boldAria") }));
    expect(onCommit).toHaveBeenCalledWith({ text: "ab**cd**ef", selection: { start: 4, end: 6 } });
  });

  it("完全没有选区时点链接：在光标处插入，用 URL 当链接文字", () => {
    const { container, onCommit } = renderHarness({ remembered: null });
    select(container, 6, 6);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkAria") }));
    fireEvent.change(
      screen.getByRole("textbox", { name: t("typography.inline.linkPlaceholder") }),
      {
        target: { value: "https://x.dev/a" },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.linkApply") }));
    const inserted = "[https://x.dev/a](https://x.dev/a)";
    expect(onCommit).toHaveBeenCalledWith({
      text: `abcdef${inserted}`,
      selection: { start: 6, end: 6 + inserted.length },
    });
  });

  it("disabled 时加粗 / 字号 / 链接都不可点", () => {
    renderHarness({ disabled: true });
    for (const key of ["boldAria", "sizeAria", "linkAria"] as const) {
      expect(screen.getByRole("button", { name: t(`typography.inline.${key}`) })).toBeDisabled();
    }
  });
});

/** 页面里已渲染的静态预览块（只读文本）与它的结构化写回目标。 */
function makePreviewTarget(initial: RichValue) {
  let current = initial;
  const element = document.createElement("div");
  element.className = "rf-inline-mark-static";
  document.body.appendChild(element);
  const commits: { next: RichValue; selection: InlineRange }[] = [];
  const target = {
    read: () => current,
    commit: (next: RichValue, selection: InlineRange) => {
      commits.push({ next, selection });
      current = next;
    },
  };
  registerPreviewField(element, target);
  return {
    element,
    commits,
    setRange: (range: InlineRange | null) => act(() => setPreviewFieldRange(element, range)),
  };
}

function renderPreviewToolbar() {
  const onCommit = vi.fn();
  const view = render(
    <AntdApp>
      <InlineMarkButtons getTarget={() => null} onCommit={onCommit} />
    </AntdApp>,
  );
  return { ...view, onCommit };
}

function byPrefix(prefix: string): HTMLElement {
  return screen.getByRole("button", { name: (name: string) => name.startsWith(prefix) });
}

function visibleCustomSizeInput(): Element | null {
  const selector = '[aria-label="' + t("typography.inline.sizeCustomAria") + '"]';
  const inputs = Array.from(document.querySelectorAll(selector));
  return (
    inputs.find((node) => {
      const dropdown = node.closest(".ant-dropdown");
      if (!dropdown) return true;
      return !/leave|hidden/.test(dropdown.className);
    }) ?? null
  );
}

describe("InlineMarkButtons · ISSUE-008 custom size menu & focus guards", () => {
  it("008: custom size menu stays open, accepts 1.15, applies it and resets on reopen", async () => {
    const { container, onCommit } = renderHarness();
    select(container, 2, 4);
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.sizeAria") }));
    fireEvent.click(await screen.findByText(t("typography.inline.sizeCustom")));

    const input = screen.getByLabelText(t("typography.inline.sizeCustomAria"));
    fireEvent.change(input, { target: { value: "1.15" } });
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.sizeApply") }));

    expect(onCommit).toHaveBeenCalledWith({
      text: "ab{@size=1.15}cd{@}ef",
      selection: { start: 14, end: 16 },
    });
    // 菜单关闭（rc-motion 的离场节点在 jsdom 里不卸载，按"非离场/非隐藏的弹层里没有自定义输入框"判定）。
    await waitFor(() => expect(visibleCustomSizeInput()).toBeNull());

    // 再次打开字号菜单：不残留自定义输入区。
    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.sizeAria") }));
    await screen.findByText(t("typography.inline.sizeCustom"));
    expect(visibleCustomSizeInput()).toBeNull();
  });

  it("008: toolbar buttons and menu items prevent mousedown default; custom input stays focusable", async () => {
    renderHarness();
    for (const name of [
      t("typography.inline.boldAria"),
      t("typography.inline.sizeAria"),
      t("typography.inline.linkAria"),
      t("typography.inline.color"),
    ]) {
      const button = screen.getByRole("button", { name });
      const down = createEvent.mouseDown(button);
      fireEvent(button, down);
      expect(down.defaultPrevented).toBe(true);
    }

    fireEvent.click(screen.getByRole("button", { name: t("typography.inline.sizeAria") }));
    const item = await screen.findByText("110%");
    const itemDown = createEvent.mouseDown(item);
    fireEvent(item, itemDown);
    expect(itemDown.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByText(t("typography.inline.sizeCustom")));
    const input = await screen.findByLabelText(t("typography.inline.sizeCustomAria"));
    const inputDown = createEvent.mouseDown(input);
    fireEvent(input, inputDown);
    expect(inputDown.defaultPrevented).toBe(false);
  });
});

describe("InlineMarkButtons · ISSUE-007 preview selection & live icon states", () => {
  it("007: preview selection formats rich.runs directly (no noTarget); mixed bold toggles whole range", () => {
    const preview = makePreviewTarget({
      text: "abcdef",
      runs: [{ start: 0, end: 2, bold: true }],
    });
    const { onCommit } = renderPreviewToolbar();
    preview.setRange({ start: 0, end: 4 });

    const bold = screen.getByRole("button", { name: t("typography.inline.boldAria") });
    expect(bold.getAttribute("aria-pressed")).toBe("mixed");
    expect(bold.getAttribute("data-state")).toBe("mixed");

    fireEvent.click(bold);
    expect(preview.commits[0]).toEqual({
      next: { text: "abcdef", runs: [{ start: 0, end: 4, bold: true }] },
      selection: { start: 0, end: 4 },
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByText(t("typography.inline.noTarget"))).toBeNull();

    // 整段已加粗：active；再点一次整段取消（而不是只取消半边）。
    preview.setRange({ start: 0, end: 4 });
    fireEvent.click(bold);
    expect(preview.commits[1].next.runs).toEqual([]);
  });

  it("007: icons mirror selection state — bold / size badge / color dot / link", async () => {
    const preview = makePreviewTarget({
      text: "abcdef",
      runs: [
        {
          start: 0,
          end: 4,
          bold: true,
          size: 1.1,
          color: "#c0392b",
          link: "https://a.example",
        },
      ],
    });
    renderPreviewToolbar();

    // 无选区：全部中性 inactive、基础名可定位、没有徽标 / 色点。
    expect(byPrefix(t("typography.inline.boldAria")).getAttribute("data-state")).toBe("inactive");
    expect(byPrefix(t("typography.inline.sizeAria")).getAttribute("aria-pressed")).toBe("false");
    expect(byPrefix(t("typography.inline.color")).getAttribute("aria-pressed")).toBe("false");
    expect(document.querySelector(".rf-inline-mark-size-badge")).toBeNull();
    expect(document.querySelector(".rf-inline-mark-color-dot")).toBeNull();

    preview.setRange({ start: 0, end: 4 });

    const bold = screen.getByRole("button", { name: t("typography.inline.boldAria") });
    expect(bold.getAttribute("aria-pressed")).toBe("true");
    expect(bold.getAttribute("data-state")).toBe("active");

    const size = byPrefix(t("typography.inline.sizeAria"));
    expect(size.getAttribute("aria-pressed")).toBe("true");
    expect(size.getAttribute("data-state")).toBe("active");
    expect(size.getAttribute("aria-label")).toBe(`${t("typography.inline.sizeAria")} · 110%`);
    expect(size.querySelector(".rf-inline-mark-size-badge")?.textContent).toBe("110%");

    const color = byPrefix(t("typography.inline.color"));
    expect(color.getAttribute("aria-pressed")).toBe("true");
    expect(color.getAttribute("data-state")).toBe("active");
    expect(color.getAttribute("aria-label")).toBe(`${t("typography.inline.color")} · #c0392b`);
    const dot = color.querySelector(".rf-inline-mark-color-dot");
    expect(dot?.getAttribute("data-color")).toBe("#c0392b");

    const link = byPrefix(t("typography.inline.linkAria"));
    expect(link.getAttribute("aria-pressed")).toBe("true");
    expect(link.getAttribute("data-state")).toBe("active");
    expect(link.getAttribute("aria-label")).toBe(
      `${t("typography.inline.linkAria")} · https://a.example`,
    );

    // 悬停 tooltip 带当前值（字号 / 颜色 / 链接）。
    fireEvent.mouseEnter(size);
    expect(
      await screen.findByText(t("typography.inline.sizeValue", { value: "110%" })),
    ).toBeInTheDocument();

    // 选区移到没格式的一段：状态熄灭、基础名恢复。
    preview.setRange({ start: 4, end: 6 });
    expect(
      screen
        .getByRole("button", { name: t("typography.inline.boldAria") })
        .getAttribute("data-state"),
    ).toBe("inactive");
    expect(
      screen
        .getByRole("button", { name: t("typography.inline.sizeAria") })
        .getAttribute("data-state"),
    ).toBe("inactive");
    expect(
      screen.getByRole("button", { name: t("typography.inline.color") }).getAttribute("data-state"),
    ).toBe("inactive");
    expect(
      screen
        .getByRole("button", { name: t("typography.inline.linkAria") })
        .getAttribute("data-state"),
    ).toBe("inactive");
    expect(document.querySelector(".rf-inline-mark-size-badge")).toBeNull();
    expect(document.querySelector(".rf-inline-mark-color-dot")).toBeNull();
  });

  it("007: partial / multi values show mixed state without value badges", () => {
    const preview = makePreviewTarget({
      text: "abcdef",
      runs: [
        {
          start: 0,
          end: 2,
          bold: true,
          size: 1.1,
          color: "#c0392b",
          link: "https://a.example",
        },
        { start: 2, end: 4, size: 1.25, color: "#123456", link: "https://b.example" },
      ],
    });
    renderPreviewToolbar();
    preview.setRange({ start: 0, end: 4 });

    for (const base of [
      t("typography.inline.boldAria"),
      t("typography.inline.sizeAria"),
      t("typography.inline.color"),
      t("typography.inline.linkAria"),
    ]) {
      const button = screen.getByRole("button", { name: base });
      expect(button.getAttribute("aria-pressed")).toBe("mixed");
      expect(button.getAttribute("data-state")).toBe("mixed");
    }
    expect(document.querySelector(".rf-inline-mark-size-badge")).toBeNull();
    expect(document.querySelector(".rf-inline-mark-color-dot")).toBeNull();
  });
});
