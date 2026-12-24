// SPDX-License-Identifier: Apache-2.0
/**
 * 行内格式右键菜单的紧凑档守卫（ISSUE-011）。
 *
 * jsdom 不求值布局，照 `resume-dropdown-width.test.ts` 的做法直接读样式原文断言：
 * 宽度按内容自适应、上限 200px、项紧凑（13px / 1.45 / padding-block 3px），
 * 且旧的 168px 最小宽度不再回流。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function css(): string {
  return readFileSync([process.cwd(), "src", "styles", "inline-mark-menu.css"].join("/"), "utf8");
}

describe("行内格式右键菜单紧凑档（ISSUE-011）", () => {
  it("菜单宽度按内容自适应，上限 200px，不再有 168px 硬下限", () => {
    const source = css();
    expect(source).toContain("width: max-content");
    expect(source).toContain("max-width: 200px");
    expect(source).not.toContain("min-width: 168px");
  });

  it("菜单项紧凑：13px / 行高 1.45 / 上下 padding 3px", () => {
    const source = css();
    expect(source).toContain("font-size: 13px");
    expect(source).toContain("line-height: 1.45");
    expect(source).toContain("padding-block: 3px");
  });

  it("分隔线收紧到 2px 上下边距", () => {
    const source = css();
    expect(source).toContain("margin: 2px 0;");
  });

  it("子菜单弹层（portal 到根菜单子树外）按同源类收口", () => {
    const source = css();
    expect(source).toContain(".rf-inline-mark-menu-popup");
    expect(source).toContain("font-size: 13px");
  });

  it("外壳不套限高：链接输入行纳入外壳，限高只落在菜单列表区", () => {
    const source = css();
    const shell = source.match(/\.rf-inline-mark-popup\s*\{[^}]*\}/)?.[0] ?? "";
    expect(shell).not.toContain("max-height");
    // 列表区仍按剩余可用高度限高（CSS 变量由组件写入）。
    expect(source).toContain("--rf-inline-menu-max-h");
  });
});
