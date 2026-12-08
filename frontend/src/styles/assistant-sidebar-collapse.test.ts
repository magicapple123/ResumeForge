// SPDX-License-Identifier: Apache-2.0
/**
 * Q17 的样式守卫：收起态靠 `:has()` 改栅格、靠内容区左上角的浮层按钮给回入口。
 * jsdom 不做布局计算，这两件事只能读样式原文钉住。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function css(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
}

function ruleBlock(name: string, selector: string): string {
  const source = css(name);
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start));
}

describe("助手会话栏收起态样式（Q17 / #31）", () => {
  it("收起时页面栅格降为一列，不留侧栏列与 gap", () => {
    const source = css("assistant-sidebar-collapse.css");
    const rule = source.slice(source.indexOf(":has(.assistant-sidebar-slot.is-collapsed)"));
    expect(source).toContain(".assistant-page:has(.assistant-sidebar-slot.is-collapsed)");
    expect(rule).toContain("grid-template-columns: minmax(0, 1fr)");
  });

  it("收起时页面成为展开按钮的定位父级", () => {
    const block = ruleBlock(
      "assistant-sidebar-collapse.css",
      ".assistant-page:has(.assistant-sidebar-slot.is-collapsed)",
    );
    expect(block).toContain("position: relative");
  });

  it("展开入口绝对定位在助手内容区左上角，不再是窗口坐标", () => {
    const block = ruleBlock("assistant-sidebar-collapse.css", ".assistant-sidebar-expand-fab");
    expect(block).toContain("position: absolute");
    // 反证 #31：fixed + left: 8px 是窗口绝对坐标，按钮会压在主侧栏上。
    expect(block).not.toContain("position: fixed");
    expect(block).not.toMatch(/left:\s*8px/);
    expect(block).toMatch(/left:\s*0/);
    expect(block).toMatch(/top:\s*2px/);
    // 只用既有 token，不新造颜色。
    expect(block).toContain("var(--rf-surface)");
    expect(block).toContain("var(--rf-border-subtle)");
  });

  it("页头给展开按钮让出位置，标题不被压住", () => {
    const block = ruleBlock(
      "assistant-sidebar-collapse.css",
      ".assistant-page:has(.assistant-sidebar-slot.is-collapsed) .assistant-header",
    );
    expect(block).toContain("padding-inline-start: 40px");
  });
});
