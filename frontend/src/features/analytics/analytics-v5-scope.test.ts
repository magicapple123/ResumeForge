// SPDX-License-Identifier: Apache-2.0
/**
 * 求职统计 V5 CSS 作用域守卫（ISSUE-022 P2-1）。
 *
 * 三份 V5 样式表里的每个选择器分支都必须挂在 V5 根类 `.rv` 之下（或 `[data-theme="dark"] .rv`、
 * 以及按"页面里含 `.rv`"才命中的 `.app-content:has(.rv)` 这类根级宿主规则），防止 `.unit`、
 * `.rf-cell` 这种通用类名漏到其它页面造成全局样式污染。
 *
 * 解析口径：
 * - 注释先剥掉；`@media` / `@supports` 递归检查内部规则；`@keyframes` 关键帧（from/to/百分比）
 *   不是选择器，整块跳过；
 * - 逗号分隔的选择器列表**逐分支**检查（只拆括号/方括号/引号之外的顶层逗号）；
 * - 只允许 `:root` 形态的根级变量规则（当前三份文件里没有）。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

const V5_STYLES = ["analytics-v5-base.css", "analytics-v5-charts.css", "analytics-v5-media.css"];

function readStyle(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, (comment) =>
    String.fromCharCode(10).repeat((comment.match(/\n/g) ?? []).length),
  );
}

/** 收集一份 CSS 里所有样式规则的"选择器串"（不含 at-rule 的 prelude 与关键帧帧名）。 */
function collectSelectorLists(source: string): string[] {
  const text = stripComments(source);
  const out: string[] = [];

  const walk = (start: number, end: number): void => {
    let i = start;
    while (i < end) {
      while (i < end && /\s/.test(text[i])) i += 1;
      if (i >= end) break;
      let j = i;
      let paren = 0;
      let bracket = 0;
      let quote = "";
      while (j < end) {
        const ch = text[j];
        if (quote) {
          if (ch === "\\") j += 1;
          else if (ch === quote) quote = "";
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "(") {
          paren += 1;
        } else if (ch === ")") {
          paren -= 1;
        } else if (ch === "[") {
          bracket += 1;
        } else if (ch === "]") {
          bracket -= 1;
        } else if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";" || ch === "}")) {
          break;
        }
        j += 1;
      }
      if (j >= end) break;
      const prelude = text.slice(i, j).trim();
      if (text[j] === ";") {
        i = j + 1;
        continue;
      }
      if (text[j] === "}") {
        i = j + 1;
        continue;
      }
      // 找到与 `{` 配对的 `}`。
      let depth = 1;
      let k = j + 1;
      let q2 = "";
      while (k < end && depth > 0) {
        const ch = text[k];
        if (q2) {
          if (ch === "\\") k += 1;
          else if (ch === q2) q2 = "";
        } else if (ch === '"' || ch === "'") {
          q2 = ch;
        } else if (ch === "{") {
          depth += 1;
        } else if (ch === "}") {
          depth -= 1;
        }
        k += 1;
      }
      const bodyStart = j + 1;
      const bodyEnd = k - 1;
      if (prelude.startsWith("@")) {
        const name = prelude.slice(1).split(/[\s(]/)[0].toLowerCase();
        if (name === "media" || name === "supports" || name === "layer") {
          walk(bodyStart, bodyEnd);
        }
        // `@keyframes`（from / to / 百分比）不是选择器，整块跳过；其它 at-rule（如 @font-face）同理。
      } else if (prelude) {
        out.push(prelude);
      }
      i = k;
    }
  };

  walk(0, text.length);
  return out;
}

/** 顶层逗号拆分：括号 / 方括号 / 引号里的逗号不拆（如 `:is(a, b)`、`:has(.a, .b)`）。 */
function splitSelectorBranches(selectorList: string): string[] {
  const branches: string[] = [];
  let current = "";
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (quote) {
      current += ch;
      if (ch === "\\" && i + 1 < selectorList.length) {
        current += selectorList[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = "";
      }
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket -= 1;
    if (ch === "," && paren === 0 && bracket === 0) {
      if (current.trim()) branches.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) branches.push(current.trim());
  return branches;
}

/** 合法分支：V5 根类 `.rv` 之下、深色覆盖、或按"页面含 `.rv`"才命中的根级宿主规则 / `:root`。 */
const ALLOWED_BRANCH = [
  /^\.rv(?![A-Za-z0-9_-])/,
  /^\[data-theme=(?:"dark"|'dark')\]\s+\.rv(?![A-Za-z0-9_-])/,
  /^\.app-content:has\(\s*\.rv\s*\)$/,
  /^:root(?![A-Za-z0-9_-])/,
];

function bareBranches(source: string): string[] {
  const offenders: string[] = [];
  for (const selectorList of collectSelectorLists(source)) {
    for (const branch of splitSelectorBranches(selectorList)) {
      if (!ALLOWED_BRANCH.some((pattern) => pattern.test(branch))) offenders.push(branch);
    }
  }
  return offenders;
}

describe("V5 CSS 全部选择器限定在 .rv 作用域内", () => {
  it("解析器本身能看到规则（防空扫描假绿）", () => {
    const lists = V5_STYLES.map((name) => collectSelectorLists(readStyle(name)));
    expect(lists[0].length).toBeGreaterThan(40);
    expect(lists[1].length).toBeGreaterThan(40);
    expect(lists[2].length).toBeGreaterThan(40);
    // media 档位解析得到的是 @media 内部规则，而不是 `@media (...)` 本身或 `from/to`。
    expect(lists[2].some((s) => s.includes("@media"))).toBe(false);
    expect(lists[1].some((s) => /^from\b|^to\b/.test(s))).toBe(false);
  });

  it.each(V5_STYLES)("%s 不存在裸选择器分支（每个分支都带 .rv 或合法根级）", (name) => {
    const offenders = bareBranches(readStyle(name));
    expect(
      offenders,
      `${name} 里这些选择器没挂 .rv，会漏到 V5 统计页之外造成全局样式污染：\n${offenders.join("\n")}`,
    ).toEqual([]);
  });

  it("原先裸写的通用/组件类名现在都以 .rv 前缀出现", () => {
    const all = V5_STYLES.map(readStyle).join("\n");
    const required = [
      ".rv .rf-cell",
      ".rv .rf-cell + .rf-cell::before",
      ".rv .rf-stage",
      ".rv .unit",
      ".rv .ring-track",
      ".rv .ring-progress",
      ".rv .rf-explain",
      ".rv .rf-explain svg",
      ".rv .rf-explain button",
      ".rv .rf-explain button:hover",
      ".rv .rf-help .rf-info",
      ".rv .rf-info .rf-ht",
      ".rv .rf-info p",
      ".rv .rf-info h5",
      ".rv .rf-series",
      ".rv .timing-head",
      ".rv .rf-times",
      ".rv .rf-cell:nth-child(3)::before",
      ".rv .gauge svg + svg",
    ];
    for (const selector of required) {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      expect(all, `缺少限定后的选择器：${selector}`).toMatch(new RegExp(`${escaped}\\s*[,{]`));
    }
  });
});
