// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-020：设置导航图标槽的样式守约测试。jsdom 不做布局计算，这里直接读样式原文钉住：
 * - 原 12×2px 品牌短横线（`.settings-nav-item::before`）已随图标取代而移除；
 * - 图标槽是固定 16px、二级文字色；选中项图标走品牌色、文字保持加粗；
 * - 图标与文字间距 8px。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function readSettingsShell(): string {
  return readFileSync([process.cwd(), "src", "styles", "settings-shell.css"].join("/"), "utf8");
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "");
}

function ruleBlock(source: string, selector: string): string {
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start));
}

describe("设置导航图标样式（ISSUE-020）", () => {
  it("no longer renders the 12×2px brand short bar via ::before", () => {
    const source = stripComments(readSettingsShell());
    expect(source).not.toContain(".settings-nav-item::before");
    expect(source).not.toContain('.settings-nav-item[aria-current="page"]::before');
  });

  it("defines a fixed 16px icon slot with secondary text color", () => {
    const source = stripComments(readSettingsShell());
    const block = ruleBlock(source, ".settings-nav-icon");
    expect(block).toContain("flex: 0 0 16px");
    expect(block).toContain("width: 16px");
    expect(block).toContain("height: 16px");
    expect(block).toContain("font-size: 16px");
    expect(block).toContain("var(--rf-text-secondary)");
  });

  it("paints the active icon in brand color", () => {
    const source = stripComments(readSettingsShell());
    const block = ruleBlock(source, '.settings-nav-item[aria-current="page"] .settings-nav-icon');
    expect(block).toContain("var(--rf-brand)");
  });

  it("uses an 8px gap between icon and label", () => {
    const source = stripComments(readSettingsShell());
    const block = ruleBlock(source, ".settings-nav-item");
    expect(block).toContain("gap: 8px");
  });
});
