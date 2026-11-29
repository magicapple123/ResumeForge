// SPDX-License-Identifier: Apache-2.0
/**
 * 输入区窄栏与只读模型 chip 的样式契约（T11）。
 *
 * jsdom 不求值布局，所以直接读 CSS 原文断言：判窄必须按**容器**宽度（左栏可拖到 380，
 * 视口媒体查询看不见左栏变窄），工具栏允许换行（窄栏不出现横向滚动），语音槽位有样式锚点。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function css(): string {
  return readFileSync([process.cwd(), "src", "styles", "assistant-composer.css"].join("/"), "utf8");
}

describe("输入区窄栏", () => {
  it("输入区是容器查询容器（按实际宽度判窄，而不是视口）", () => {
    const source = css();
    expect(source).toContain("container-type: inline-size");
  });

  it("< 480px 时模型名让位：chip 只留推理等级（左栏拖到 380 时右侧仍放得下三个控件）", () => {
    const rule = /@container \(max-width: 479px\) \{([\s\S]*?)\n\}/.exec(css())?.[1] ?? "";
    // R06-B 之前这条规则把整枚只读模型 chip 隐藏掉。合并成「模型 · 推理等级」之后
    // 它可点了，整枚隐藏等于窄栏里改不了推理等级——所以改成只收掉模型名，
    // chip / 麦克风 / 发送三个控件并排放得下（验收项 9）。
    expect(rule).toContain(".assistant-reasoning-chip-model");
    expect(rule).toContain(".assistant-reasoning-chip-sep");
    expect(rule).toContain("display: none");
  });

  it("工具栏可换行，窄栏不出现横向滚动", () => {
    const block = /\.assistant-composer-utility \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(block).toContain("flex-wrap: wrap");
  });

  it("语音槽位有样式锚点（W4 只往槽位里填按钮，不改结构）", () => {
    expect(css()).toContain(".composer-voice-slot");
  });

  it("发送键外层包裹是 inline-flex（否则 span 带来基线间隙把工具栏顶高）", () => {
    const block = /\.assistant-composer-send-wrap \{([\s\S]*?)\}/.exec(css())?.[1] ?? "";
    expect(block).toContain("display: inline-flex");
  });
});

describe("设置页权限卡 2×2（11-1）", () => {
  /** 去掉注释后的样式表：注释里会提到"不要写 display: contents"，不能被断言误伤。 */
  function bare(): string {
    return css().replace(/\/\*[\s\S]*?\*\//g, "");
  }

  /** 网格主体：`.assistant-permission-grid`（TSX 里挂在 `Radio.Group` 上的类名）。 */
  function gridRule(): string {
    return (
      /\.assistant-permission-stack \.assistant-permission-grid \{([\s\S]*?)\}/.exec(bare())?.[1] ??
      ""
    );
  }

  it("选项区是两列等宽网格，列间距 24 / 行间距 8", () => {
    const block = gridRule();
    expect(block).toContain("display: grid");
    expect(block).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(block).toContain("gap: 8px 24px");
    expect(block).toContain("align-items: start");
  });

  it("四个选项占满轨道：网格内撤掉 280px 上限（否则两列里仍只用左侧一小块）", () => {
    const style = bare();
    expect(style).toMatch(
      /\.assistant-permission-grid \.assistant-permission-option \{\s*max-width: none;/,
    );
    expect(style).toMatch(
      /\.assistant-permission-grid > \.ant-radio-wrapper \{[\s\S]*?margin-inline-end: 0;/,
    );
    // 容器那层 Space 是 `inline-flex`（按内容收缩）：不撑满的话网格只有内容宽（实测 514px），
    // 两列轨道各 245px，右侧依旧空 475px——等于把"一列窄"换成"两列都窄"。
    expect(style).toMatch(/\.assistant-permission-stack \{[\s\S]*?width: 100%;/);
  });

  it("不做宽选择器：不用 `display: contents` 摊平 antd 的 Space，也不靠 `:has()` 定位", () => {
    // 这两条是 11-1 收口时改掉的实现方式：`display: contents` / `.settings-card ... :has()`
    // 都会顺手影响 `.settings-card` 里其它卡的 Space（副作用面远超这张卡）。
    const style = bare();
    expect(style).not.toContain("display: contents");
    // `:has()` 的禁令只针对**这张权限卡**（以及包着它的 `.settings-card`）里的定位写法——
    // 那才是 11-1 出事的形态，副作用会溢出到同卡槽的其它卡。
    // 输入区自己的焦点环 `.assistant-composer:has(textarea:focus)` 不属此类：选择器只落在
    // 输入区容器上，影响面就是它自己；换成 `:focus-within` 会把「点工具栏按钮（+ / 权限 / 发送）」
    // 也点亮，而那正是上方注释要排除的行为，写不出等价效果。整文件一刀切会把这条合法用法一起判红，
    // 于是一年多来第一次有人在输入区用 `:has()` 时，红的信息指向的是"权限卡"，而不是真正的风险点。
    expect(style).not.toMatch(/\.assistant-permission[^{]*:has\(/);
    expect(style).not.toMatch(/\.settings-card[^{]*:has\(/);
  });

  it("按容器宽度分档：卡片内容区 ≤620px 塌单列（不用视口媒体查询）", () => {
    const style = bare();
    expect(style).toMatch(/\.assistant-permission-stack \{[\s\S]*?container-type: inline-size;/);
    expect(style).toContain("container-name: rf-permission");
    const narrow =
      /@container rf-permission \(max-width: 620px\) \{([\s\S]*?)\n\}/.exec(style)?.[1] ?? "";
    expect(narrow).toContain("grid-template-columns: minmax(0, 1fr)");
  });

  it("assistant-composer.css 的 `:has(` 只允许 1 处（输入区焦点环），新增必须先想清楚", () => {
    // 上面两条定点断言只守住"权限卡别用 `:has()` 定位"，拦不住"在别处再写一个宽 `:has()`"：
    // 往 `.assistant-composer-utility` 注入 `:has(.ant-btn:hover)` 时，那三条守卫全绿放行。
    // 这里补一条**计数棘轮**（与 `theme/breakpointGuard.test.ts` 的 LEGACY 计数同一范式）：
    // 数量只许降不许升——想加第二处就必须先改这个数字，等于强制一次显式决策。
    // 计数前先剥注释（`bare()`）：注释里出现 `:has(` 会被正则误算。本文件当前注释里没有
    // （实测剥与不剥都是 1），但这条防线是为"以后有人在注释里举例写 `:has()`"准备的。
    // 注意这条只数个数、不认是哪一处：焦点环本身该不该在，由上面那条"不做宽选择器"的注释说明。
    const style = bare();
    const hits = style.match(/:has\(/g) ?? [];
    expect(hits.length, "本文件只允许输入区焦点环那一处 `:has()`").toBe(1);
  });
});
