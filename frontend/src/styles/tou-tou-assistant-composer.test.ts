// SPDX-License-Identifier: Apache-2.0
/**
 * #05 浮窗录音工具栏单行的样式契约。
 *
 * jsdom 不求值布局，所以这里直接读 CSS 原文钉住三条**结构性**约束：
 *
 * 1. 浮窗里提交组（推理档位 / 麦克风 / 发送）是 `nowrap`——换行时只许左侧信息性控件让位，
 *    计时、结束录音和发送键不能分家；
 * 2. 三级压缩按计划顺序存在：先收模型名（≤560）→ 再压权限/联网文字（≤460）→ 最后收只读
 *    的用量 chip（≤400）。阈值写成内容宽（`@container`），不是视口宽度——浮窗卡宽
 *    `min(760px, 100vw - 24px)`，两者不是一回事；
 * 3. 整页输入区不受影响：`assistant-composer.css` 里那条允许换行的规则必须还在。
 *
 * 放在 `src/styles/` 是因为它读的是样式原文（与 `tou-tou-tip-pointer-events.test.ts` 同一套做法）。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function read(relative: string): string {
  return readFileSync([process.cwd(), "src", ...relative.split("/")].join("/"), "utf8");
}

/** 浮窗那条范围前缀：三级压缩必须都限定在它里面。 */
const FLOATING = ".tt-assistant-card .assistant-page--floating";

/** 取出某个 `@container (max-width: Npx)` 块的内容（只到下一个未缩进的 `}`）。 */
function containerBlock(css: string, width: number): string {
  const start = css.indexOf(`@container (max-width: ${width}px) {`);
  if (start < 0) return "";
  const rest = css.slice(start);
  const end = rest.indexOf("\n}\n");
  return end < 0 ? rest : rest.slice(0, end);
}

describe("浮窗录音工具栏单行（#05）", () => {
  const css = read("features/tou-tou/tou-tou-assistant.css");

  it("浮窗里提交组不换行（计时 / 结束 / 发送永远同一行）", () => {
    const submit = new RegExp(
      `${FLOATING.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\.assistant-composer-submit \\{([\\s\\S]*?)\\}`,
    ).exec(css)?.[1];
    expect(submit, "缺少浮窗提交组的样式块").toBeTruthy();
    expect(submit).toContain("flex-wrap: nowrap");
    expect(submit).toContain("min-width: 0");
  });

  it("录音胶囊在浮窗里按内容宽，不占 92px 固定槽", () => {
    const slot =
      /\.tt-assistant-card \.assistant-page--floating \.voice-input\.is-recording \{([\s\S]*?)\}/.exec(
        css,
      )?.[1];
    expect(slot).toBeTruthy();
    expect(slot).toContain("flex: 0 0 auto");
  });

  it("三级压缩按「模型名 → 权限/联网文字 → 用量 chip」的顺序逐级生效", () => {
    const tier1 = containerBlock(css, 560);
    expect(tier1).toContain(FLOATING);
    expect(tier1).toContain(".assistant-reasoning-chip-model");
    expect(tier1).toContain("display: none");

    const tier2 = containerBlock(css, 460);
    expect(tier2).toContain(".assistant-permission-label");
    expect(tier2).toContain(".assistant-context-toggle > span");
    // 文字只能视觉隐藏（保住可访问名称），不能 display:none。
    expect(tier2).toContain("clip-path: inset(50%)");
    expect(tier2).not.toContain("display: none");

    const tier3 = containerBlock(css, 400);
    expect(tier3).toContain(".assistant-context-usage-chip");
    expect(tier3).toContain("display: none");
  });

  it("三级阈值是内容宽（容器查询），且一级比一级窄", () => {
    const widths = [
      ...css.matchAll(/@container \(max-width: (\d+)px\) \{\s*\n\s*\.tt-assistant-card/g),
    ].map((match) => Number(match[1]));
    expect(widths).toEqual([560, 460, 400]);
    // 不写视口媒体查询：浮窗卡宽不是视口宽。
    expect(css).not.toMatch(/@media \(max-width: 460px\)/);
  });

  it("整页输入区仍允许换行（本项只收紧浮窗）", () => {
    const page = read("styles/assistant-composer.css");
    const actions = /\.assistant-composer-actions \{([\s\S]*?)\}/.exec(page)?.[1] ?? "";
    expect(actions).toContain("flex-wrap: wrap");
  });
});
