// SPDX-License-Identifier: Apache-2.0
/**
 * I-10：工具条的颜色按钮必须用**自绘调色板**，不能再用 `FontColorsOutlined`。
 *
 * 守三条，都是"看图才发现"的那类退化：
 *
 * 1. 图标不是 antd 的 A+横杠（`.anticon-font-colors`）——那条横杠在没有下划线按钮的工具条里
 *    会被读成下划线；
 * 2. 自绘 SVG 全部走 `currentColor`（深色主题下不能固定成浅色主题的黑），且 `1em` 尺寸
 *    （跟着按钮字号缩放，写死 16px 会在不同 `size` 下错位）；
 * 3. DF-5（被 ISSUE-007 改写口径）：无选区 / 无统一颜色时触发器保持**中性**（不出现色块、
 *    不写死背景色）；**只有**选区确有统一自定义色时才显示一枚真实 hex 小色点，部分 / 多色
 *    仍是 mixed 中性（不再"恒显红块"，也不"永不显示颜色"）。
 */
import { App as AntdApp } from "antd";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import InlineMarkButtons from "./InlineMarkButtons";
import {
  registerPreviewField,
  resetInlineMarkFieldsForTests,
  setPreviewFieldRange,
} from "../editor/lastFocusedTextarea";
import type { InlineRange } from "./inlineMarks";
import type { RichValue } from "../inline/richRuns";

afterEach(() => {
  cleanup();
  resetInlineMarkFieldsForTests();
  document.body.innerHTML = "";
});

function renderToolbar() {
  return render(
    <AntdApp>
      <InlineMarkButtons onCommit={() => undefined} />
    </AntdApp>,
  );
}

function attachPreview(initial: RichValue) {
  const element = document.createElement("div");
  element.className = "rf-inline-mark-static";
  document.body.appendChild(element);
  let current = initial;
  registerPreviewField(element, {
    read: () => current,
    commit: (next) => {
      current = next;
    },
  });
  return {
    setRange: (range: InlineRange | null) => act(() => setPreviewFieldRange(element, range)),
  };
}

describe("I-10 · color button glyph", () => {
  it("renders the self-drawn palette instead of the antd font-colors icon", () => {
    const { container } = renderToolbar();
    const button = screen.getByRole("button", { name: t("typography.inline.color") });
    expect(button.querySelector(".anticon-font-colors")).toBeNull();

    const svg = button.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("width")).toBe("1em");
    expect(svg?.getAttribute("height")).toBe("1em");

    // 颜色必须跟随主题：路径与圆点都用 currentColor，不出现写死的黑/白。
    const painted = Array.from(container.querySelectorAll("path, circle"));
    expect(painted.length).toBeGreaterThan(0);
    for (const node of painted) {
      for (const attr of ["stroke", "fill"]) {
        const value = node.getAttribute(attr) ?? "currentColor";
        if (value === "none") continue;
        expect(value).toBe("currentColor");
      }
    }
  });

  it("keeps the accessible name so the button is still reachable", () => {
    renderToolbar();
    expect(screen.getByRole("button", { name: t("typography.inline.color") })).toBeInTheDocument();
  });

  it("DF-5 (007): no selection / no color stays neutral — no swatch, no hardcoded background", () => {
    const { container } = renderToolbar();
    const button = screen.getByRole("button", { name: t("typography.inline.color") });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.getAttribute("data-state")).toBe("inactive");
    expect(button.querySelector(".rf-inline-mark-color-dot")).toBeNull();
    expect(button.className).toContain("ant-btn-text");
    expect(document.querySelector(".rf-inline-mark-color-dot")).toBeNull();
    const toolbar = container.querySelector(".resume-typography-inline") as HTMLElement;
    expect(toolbar.querySelector('[style*="background"]')).toBeNull();
  });

  it("DF-5 (007): shows a real hex swatch only when the selection shares one color", () => {
    const preview = attachPreview({
      text: "abcdef",
      runs: [{ start: 0, end: 4, color: "#c0392b" }],
    });
    renderToolbar();
    preview.setRange({ start: 0, end: 4 });

    const button = screen.getByRole("button", {
      name: `${t("typography.inline.color")} · #c0392b`,
    });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("data-state")).toBe("active");
    const dot = button.querySelector(".rf-inline-mark-color-dot");
    expect(dot?.getAttribute("data-color")).toBe("#c0392b");
    // 自绘调色板图标仍然全部走 currentColor（色点单独一枚 span，不改 SVG 着色）。
    for (const node of Array.from(button.querySelectorAll("path, circle"))) {
      for (const attr of ["stroke", "fill"]) {
        const value = node.getAttribute(attr) ?? "currentColor";
        if (value === "none") continue;
        expect(value).toBe("currentColor");
      }
    }
  });

  it("DF-5 (007): mixed colors / partial coverage stay neutral without a fixed red block", () => {
    const preview = attachPreview({
      text: "abcdef",
      runs: [
        { start: 0, end: 2, color: "#c0392b" },
        { start: 2, end: 4, color: "#123456" },
      ],
    });
    renderToolbar();
    preview.setRange({ start: 0, end: 4 });

    const button = screen.getByRole("button", { name: t("typography.inline.color") });
    expect(button.getAttribute("aria-pressed")).toBe("mixed");
    expect(button.getAttribute("data-state")).toBe("mixed");
    expect(document.querySelector(".rf-inline-mark-color-dot")).toBeNull();

    // 选区落在无颜色的一段：回到 inactive 中性。
    preview.setRange({ start: 4, end: 6 });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(button.getAttribute("data-state")).toBe("inactive");
    expect(document.querySelector(".rf-inline-mark-color-dot")).toBeNull();
  });
});
