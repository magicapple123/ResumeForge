// SPDX-License-Identifier: Apache-2.0
/**
 * #30 样式守卫：列表高度只能有一个来源（变量），空态靠 min-height 撑高居中。
 * jsdom 不算布局，这两件事只能读样式原文钉住。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function css(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
}

function ruleBlock(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start));
}

describe("助手会话列表空态样式（#30）", () => {
  const empty = css("assistant-sidebar-empty.css");
  const sidebar = css("assistant-sidebar.css");

  it("高度变量定义在 .assistant-sidebar 上，值仍是 视口 − 300px", () => {
    const block = ruleBlock(empty, ".assistant-sidebar");
    expect(block).toContain("--rf-assistant-conv-list-h: calc(var(--rf-viewport-h) - 300px)");
  });

  it("max-height 与空态 min-height 取同一个变量（魔法数只有一处）", () => {
    expect(sidebar).not.toContain("calc(var(--rf-viewport-h) - 300px)");
    // 同一条选择器在文件里有多个规则块（mask / 滚动 / 高度），直接钉声明本身。
    expect(sidebar).toContain("max-height: var(--rf-assistant-conv-list-h)");
    const emptyRule = ruleBlock(
      empty,
      ".assistant-sidebar:not(.assistant-sidebar--floating) > .assistant-conversation-list.is-empty",
    );
    expect(emptyRule).toContain("min-height: var(--rf-assistant-conv-list-h)");
  });

  it("空态 flex 居中；用 min-height 而不是 height: 100%（父级不是 flex）", () => {
    const block = ruleBlock(
      empty,
      ".assistant-sidebar:not(.assistant-sidebar--floating) > .assistant-conversation-list.is-empty",
    );
    expect(block).toContain("display: flex");
    expect(block).toContain("align-items: center");
    expect(block).toContain("justify-content: center");
    expect(block).not.toContain("height: 100%");
  });
});
