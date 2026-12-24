// SPDX-License-Identifier: Apache-2.0
/**
 * ISSUE-019 样式守卫：并行日程的定位位置由 useTimelineSlide 单源 rAF 插值驱动，
 * 下列元素不允许再各自声明 `left / right / width` 定位类 CSS 过渡（避免与 rAF 双重动画）。
 * 允许保留 scale / box-shadow / background / opacity 等非定位微动效。
 */
// @ts-expect-error Node builtin: @types/node is not installed, but vitest runs in Node.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

const STYLES_DIR = [process.cwd(), "src", "styles"].join("/");

const TARGET_SELECTOR = /agenda-line|agenda-dot|agenda-diamond|agenda-head-tick|agenda-guide/;
const POSITION_PROPERTY = /\b(left|right|width)\b/;

const TRACKER_FILES = [
  "tracker-agenda.css",
  "tracker-agenda-responsive.css",
  "tracker-parity.css",
  "tracker-parity-columns.css",
  "tracker-parity-responsive.css",
];

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

interface Rule {
  selector: string;
  body: string;
}

function parseRules(css: string): Rule[] {
  const rules: Rule[] = [];
  const matcher = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(css)) !== null) {
    rules.push({ selector: match[1].trim(), body: match[2] });
  }
  return rules;
}

function transitionParts(body: string): string[] {
  const parts: string[] = [];
  for (const line of body.split("\n")) {
    const decl = line.trim();
    const prop = /^(transition(?:-property)?)\s*:/.exec(decl);
    if (!prop) continue;
    const value = decl
      .slice(decl.indexOf(":") + 1)
      .replace(/;$/, "")
      .trim();
    for (const piece of value.split(",")) {
      parts.push(piece.trim());
    }
  }
  return parts;
}

describe("tracker agenda positioning transitions", () => {
  for (const file of TRACKER_FILES) {
    it(`${file} 不在线条/节点/菱形/刻度/网格上声明 left/right/width 过渡`, () => {
      const css = stripComments(readFileSync(`${STYLES_DIR}/${file}`, "utf8"));
      const offenders: string[] = [];
      for (const rule of parseRules(css)) {
        if (!TARGET_SELECTOR.test(rule.selector)) continue;
        for (const part of transitionParts(rule.body)) {
          if (POSITION_PROPERTY.test(part)) {
            offenders.push(`${rule.selector} -> ${part}`);
          }
        }
      }
      expect(offenders).toEqual([]);
    });
  }
});
