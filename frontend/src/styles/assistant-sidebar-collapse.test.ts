// SPDX-License-Identifier: Apache-2.0
/**
 * Q17 的样式守卫：收起态靠 `:has()` 改栅格、靠 fixed 浮层按钮给回入口。
 * jsdom 不做布局计算，这两件事只能读样式原文钉住。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function css(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
}

describe("助手会话栏收起态样式（Q17）", () => {
  it("收起时页面栅格降为一列，不留侧栏列与 gap", () => {
    const source = css("assistant-sidebar-collapse.css");
    const rule = source.slice(source.indexOf(":has(.assistant-sidebar-slot.is-collapsed)"));
    expect(source).toContain(".assistant-page:has(.assistant-sidebar-slot.is-collapsed)");
    expect(rule).toContain("grid-template-columns: minmax(0, 1fr)");
  });

  it("展开入口固定在页面左缘、垂直居中", () => {
    const source = css("assistant-sidebar-collapse.css");
    const start = source.indexOf(".assistant-sidebar-expand-fab {");
    expect(start).toBeGreaterThan(-1);
    const block = source.slice(start, source.indexOf("}", start));
    expect(block).toContain("position: fixed");
    expect(block).toContain("left: 8px");
    expect(block).toMatch(/top:\s*50%/);
    expect(block).toContain("translateY(-50%)");
    // 只用既有 token，不新造颜色。
    expect(block).toContain("var(--rf-surface)");
    expect(block).toContain("var(--rf-border-subtle)");
  });
});
