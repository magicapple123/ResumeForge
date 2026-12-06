// SPDX-License-Identifier: Apache-2.0
/**
 * 光标契约守卫（#08）：**手形只属于"点一下会打开浮层"的入口**。
 *
 * 这两个入口原本是纯文本 `<span>`，改成可点之后一直留着 `cursor: text`——看起来像能
 * 直接打字，点下去却弹出另一层浮层（用户当场指出）。反过来把整页都改成 `pointer` 也是
 * 错的：说明文字要能划选，输入框要能看见文本光标。
 *
 * 读 CSS 原文断言（与 `tracker-redesign.test.ts` 同一手法）：这类"少一行就退化"的
 * 声明，靠肉眼评审守不住，而它在页面上也不至于"坏到会被发现"。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

const css = readFileSync(
  [process.cwd(), "src", "styles", "tracker-quick-edit.css"].join("/"),
  "utf8",
  // 注释里写着"原来写 text"，不剥掉的话断言会被自己的说明文字喂饱。
).replace(/\/\*[\s\S]*?\*\//g, "");

/** 取单个选择器的声明块（单行选择器，不含逗号分组）。 */
function ruleBlock(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(source);
  if (!match) throw new Error(`CSS 规则不存在：${selector}`);
  return match[1];
}

describe("快速编辑入口的光标契约", () => {
  it("可点的入口是手形（它不是输入框，点一下打开的是浮层）", () => {
    const trigger = ruleBlock(css, ".track-quick-trigger");
    expect(trigger).toContain("cursor: pointer");
    expect(trigger).not.toContain("cursor: text");
  });

  it("只读复用的纯文本（`is-static`）退回文本光标：点不开就别给手形", () => {
    expect(ruleBlock(css, ".track-quick-trigger.is-static")).toContain("cursor: text");
    expect(ruleBlock(css, ".track-quick-chip.is-static")).toContain("cursor: text");
    expect(ruleBlock(css, ".track-quick-placeholder.is-static")).toContain("cursor: default");
  });

  it("静态文本不出现「这里能改」的悬停下划线", () => {
    expect(ruleBlock(css, ".track-quick-trigger.is-static:hover")).toContain(
      "text-decoration: none",
    );
  });

  it("浮层里真正的输入框仍是文本光标（手形不能渗进要打字的地方）", () => {
    const rule = /\.track-quick-edit input,[\s\S]*?\{([^}]*)\}/.exec(css);
    expect(rule?.[1]).toContain("cursor: text");
    expect(css).toContain(".track-quick-edit textarea");
  });
});

describe("空态胶囊默认不占布局（Q8）", () => {
  it("默认 display: none，不再用 opacity 隐藏（透明元素仍占宽，会把链接图标推开）", () => {
    const block = ruleBlock(css, ".track-quick-placeholder");
    expect(block).toContain("display: none");
    expect(block).not.toContain("opacity: 0");
  });

  it("悬停整行或键盘进入时才 display: inline-flex", () => {
    expect(css).toMatch(
      /\.track-card:hover \.track-quick-placeholder[\s\S]*?\{[^}]*display:\s*inline-flex/,
    );
    expect(css).toMatch(
      /\.track-card:focus-within \.track-quick-placeholder[\s\S]*?\{[^}]*display:\s*inline-flex/,
    );
  });

  it("只读场景的空态胶囊始终隐藏", () => {
    const blocks = [...css.matchAll(/\.track-quick-placeholder\.is-static\s*\{([^}]*)\}/g)];
    expect(blocks.some((block) => block[1].includes("display: none"))).toBe(true);
  });
});
