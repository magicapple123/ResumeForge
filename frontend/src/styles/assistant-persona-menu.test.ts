// SPDX-License-Identifier: Apache-2.0
/**
 * 视角菜单的限高与分组（#23）。
 *
 * 八个视角 × 约 62px ≈ 500px：不限高时菜单会从页头一直垂到视口底部，
 * 小窗口下最后几项点不到。jsdom 不求值布局，所以这里读 CSS 原文，
 * 钉住「容器限高 + 自己滚动」这条规则。
 *
 * 为什么读文件而不是 `?inline`：Vitest 会把未列入 `test.css.include` 的 CSS
 * 替换成空模块，断言会在空文本上永远通过（同 `color-regression.test.ts` 的注释）。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function css(): string {
  return readFileSync([process.cwd(), "src", "styles", "assistant-layout.css"].join("/"), "utf8");
}

/** 取某条选择器的声明块；找不到直接抛错（改名或删规则时立刻红）。 */
function ruleBlock(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`找不到 CSS 规则：${selector}`);
  return match[1];
}

describe("视角菜单的限高与分组", () => {
  it("菜单容器限高并自己滚动", () => {
    const block = ruleBlock(css(), ".assistant-persona-menu");
    expect(block).toContain("max-height: min(60vh, 520px)");
    expect(block).toContain("overflow-y: auto");
  });

  it("分组标题有自己的样式（不与选项抢层级）", () => {
    const block = ruleBlock(css(), ".assistant-persona-group-title");
    expect(block).toContain("font-size: 11px");
  });
});
