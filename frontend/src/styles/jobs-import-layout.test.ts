// SPDX-License-Identifier: Apache-2.0
/**
 * 「从链接导入」输入区布局契约（第 2 条，2026-12-04）。
 *
 * 失败形态：`.jobs-import-field` 同时被导入表单（纵向堆叠「标签 → 控件 → 说明」）和
 * 预览行编辑格（横向 `input + 视觉补齐标记`）使用。`jobs-import.css` 在 index.css 里
 * 排在 `jobs.css` 之后，它的 `display: flex; align-items: center` 覆盖了表单的
 * `flex-direction: column`，于是标签与说明被压成一行并居中、textarea 不再横向铺满。
 *
 * 修法是把预览行那一套限定到专用类名 `.jobs-import-cell`。这条测试钉住三件事：
 * 1. `jobs-import.css` 不再定义 `.jobs-import-field`（否则覆盖会回来）；
 * 2. 表单用的 `.jobs-import-field` 仍是纵向堆叠；
 * 3. 预览行真的用了 `.jobs-import-cell`，且它仍是横向、输入框可伸缩。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function read(relativePath: string): string {
  return readFileSync([process.cwd(), "src", ...relativePath.split("/")].join("/"), "utf8");
}

/** 取某条规则（精确选择器）的声明块；找不到返回 null。 */
function ruleBody(css: string, selector: string): string | null {
  const marker = selector + " {";
  const at = css.indexOf(marker);
  if (at === -1) return null;
  const rest = css.slice(at + marker.length);
  const end = rest.indexOf("}");
  return end === -1 ? null : rest.slice(0, end);
}

describe("从链接导入：表单字段与预览行各用各的类名（第 2 条）", () => {
  const jobsCss = read("styles/jobs.css");
  const importCss = read("styles/jobs-import.css");
  const previewSource = read("features/jobs/ImportFromUrlPreviewTable.tsx");

  it("表单字段仍是纵向堆叠（标签 → 控件 → 说明）", () => {
    const body = ruleBody(jobsCss, ".jobs-import-field");
    expect(body, "jobs.css 里找不到 .jobs-import-field").not.toBeNull();
    expect(body ?? "").toMatch(/flex-direction:\s*column/);
  });

  it("jobs-import.css 不再覆盖 .jobs-import-field", () => {
    // 这个文件后加载，只要它再定义一次 .jobs-import-field，表单就会被压成横排。
    expect(importCss).not.toMatch(/\.jobs-import-field\s*[{,]/);
  });

  it("预览行用专用类名，且保持横向、输入框可伸缩", () => {
    expect(previewSource).toContain('className="jobs-import-cell"');
    expect(previewSource).toContain('className="jobs-import-cell-mark"');
    const cell = ruleBody(importCss, ".jobs-import-cell");
    expect(cell, "jobs-import.css 里找不到 .jobs-import-cell").not.toBeNull();
    expect(cell ?? "").toMatch(/display:\s*flex/);
    expect(cell ?? "").toMatch(/align-items:\s*center/);
    // 「视觉补齐」标记与输入框同行：输入框吃掉剩余宽度，标记不伸缩。
    expect(importCss).toMatch(/\.jobs-import-cell\s*>\s*\.ant-input\s*\{[^}]*flex:\s*1 1 auto/);
    expect(ruleBody(importCss, ".jobs-import-cell-mark") ?? "").toMatch(/flex:\s*none/);
  });
});
