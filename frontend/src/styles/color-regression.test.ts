// SPDX-License-Identifier: Apache-2.0
/**
 * 颜色回归（B）：把"装饰图标必须用强调色"钉死，防止再次被换成正文色。
 *
 * 上一轮把收藏星标从 `#f5a623` 改成 `--rf-warning-text`（浅色下 `#875300` 深棕），
 * 又把岗位详情、助手会话旗标的彩色图标换成了 `--rf-text-body`：浅色下只是"变灰"，
 * 深色下则与背景糊成一块。这类回归肉眼很难在几十个页面里一次看全，所以按选择器
 * 立规矩——**装饰性颜色（星标/分区图标/旗标）不许使用正文或警示文字 token**。
 *
 * 为什么直接读文件而不是 `?raw`：Vitest 会把未列入 `test.css.include` 的 CSS
 * 替换成空模块，`?raw` 拿到的也是空串（实测），断言会在"空文本"上永远通过。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

declare const process: { cwd(): string };

function readCss(...segments: string[]): string {
  return readFileSync([process.cwd(), "src", ...segments].join("/"), "utf8");
}

const designTokensRaw = readCss("theme", "design-tokens.css");
const jobsRaw = readCss("styles", "jobs.css");
const assistantContentRaw = readCss("styles", "assistant-content.css");

/** 取某条选择器的声明块；找不到直接抛错（改名/删规则时测试会立刻红）。 */
function ruleBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`CSS 中找不到规则：${selector}`);
  return match[1];
}

describe("颜色回归：装饰色不被正文色取代", () => {
  it("收藏星标使用 --rf-favorite（浅色 #f5a623）", () => {
    expect(designTokensRaw).toContain("--rf-favorite: #f5a623;");
    const block = ruleBlock(jobsRaw, ".job-favorite-button.is-favorite");
    expect(block).toContain("var(--rf-favorite)");
    expect(block).not.toContain("--rf-warning-text");
    expect(block).not.toContain("--rf-text-body");
  });

  it("岗位详情分区图标各自使用强调色", () => {
    // 描述分区用基础规则（--rf-info），其余三个分区各自覆盖。
    const sections: [string, string][] = [
      [".job-detail-section-icon", "--rf-info"],
      [".job-detail-text-section--requirements .job-detail-section-icon", "--rf-accent-violet"],
      [".job-detail-text-section--additional .job-detail-section-icon", "--rf-accent-green"],
      [".job-detail-text-section--note .job-detail-section-icon", "--rf-accent-amber"],
    ];
    for (const [selector, token] of sections) {
      const block = ruleBlock(jobsRaw, selector);
      expect(block, `${selector} 应使用 ${token}`).toContain(`var(${token})`);
      expect(block, `${selector} 不应退回正文色`).not.toContain("--rf-text-body");
    }
  });

  // 助手会话行上的「旗标」(`.assistant-conversation-flags`，置顶/收藏的琥珀色图标) 已在
  // #34 侧栏改版里整块删除：行压成单行后置顶改由「置顶」分区表达（`.assistant-pinned-section`
  // 的标题用 `--rf-text-tertiary`，本来就是文字色，不涉及装饰色），收藏标记也随之下线，
  // 所以这条断言的对象已不存在。`--rf-favorite` 的「装饰色不被正文色取代」仍由上面
  // 收藏星标那条守着；将来若把旗标加回来，这条要连同 §4.13 的文案口径一起补。

  it("助手富文本链接 hover 保持链接色而不是正文色", () => {
    const block = ruleBlock(assistantContentRaw, ".assistant-message-content--rich a:hover");
    expect(block).toContain("var(--rf-info-strong)");
    expect(block).not.toContain("--rf-text-body");
  });
});

/**
 * T9：求职进度的样式里不再写字面量颜色。
 *
 * 上一版把阶段色写成 `#5b8ff9` 并在两处各抄了一遍，深色主题下既没有对应值、也改不动
 * （改一处漏一处）。现在阶段色只存在于 `--rf-stage-*`（两套主题各一份），这条守卫
 * 保证它不会悄悄长回去。唯一的例外是白字 `color: #fff`——它压在品牌实底/阶段色块上，
 * 深浅两套主题都是浅色。
 */
describe("颜色回归：求职进度不写字面量颜色（T9）", () => {
  const HEX_LITERAL = /#[0-9a-fA-F]{3,8}\b/;
  const WHITE_TEXT = /^\s*color:\s*#(fff|ffffff);?\s*$/;

  /**
   * tracker.css 在 2026 年样式表拆分中按分段标题切成两个分片（原 514 行，超 500 行预算）。
   * 守卫必须**逐片**都读：只读其中一个文件的话，搬走的那一半再长出字面量颜色就没人拦了——
   * 而 `tracker.css` 现在只剩两行 `@import`，读它等于测空。
   */
  const TRACKER_CSS_FILES: string[][] = [
    ["styles", "tracker-board.css"],
    ["styles", "tracker-summary.css"],
    ["styles", "tracker-form.css"],
    ["styles", "tracker-route.css"],
    ["styles", "tracker-route-collapse.css"],
    ["styles", "tracker-agenda.css"],
    ["styles", "tracker-agenda-responsive.css"],
    ["styles", "tracker-parity.css"],
    ["styles", "tracker-parity-columns.css"],
    ["styles", "tracker-parity-responsive.css"],
    ["styles", "tracker-timeline.css"],
  ];

  it("tracker.css 的全部分片里除白字外没有 hex 字面量", () => {
    const offenders = TRACKER_CSS_FILES.flatMap((segments) =>
      readCss(...segments)
        .split("\n")
        .map((text, index) => ({ file: segments[1], text: text.trim(), line: index + 1 }))
        .filter((item) => HEX_LITERAL.test(item.text) && !WHITE_TEXT.test(item.text)),
    );

    expect(offenders.map((item) => `${item.file}:${item.line}  ${item.text}`)).toEqual([]);
  });
});

/**
 * 颜色回归：首页「近期提醒」启动弹窗的链接色必须是达标档 token。
 *
 * 历史写法是字面量 `#5b8ff9`（蓝）：白底只有 **3.11:1**，低于 WCAG AA 的 4.5:1。
 * 平时不显形，一旦真实数据集里有未 dismiss 的提醒（弹窗自动打开、列表里是
 * `Link to="/tracker"`），`a11y.spec.ts` / `ui-quality.spec.ts` 的 axe 扫描就会
 * 判 `serious color-contrast` —— 看起来像"首页坏了"，其实只在这一处。
 *
 * 约定：连接类颜色用 `--rf-info-strong`（白底 7.26:1，深色主题是提亮档），
 * hover 换 `--rf-brand` 压深，而不是把颜色调浅。
 */
describe("颜色回归：提醒弹窗链接色用达标 token", () => {
  const css = readCss("pages", "home", "reminderPopupSurface.css");

  it("不再出现不达标的字面量蓝", () => {
    // 只看声明行：注释里为了说明历史原因会引用旧色值，那不是"用了这个颜色"。
    const declarations = css
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^(color|background|border[a-z-]*)\s*:/.test(line))
      .join("\n");
    expect(declarations).not.toContain("#5b8ff9");
    expect(declarations).not.toContain("#3d77d6");
    expect(declarations).not.toContain("#16365c");
    expect(declarations).not.toContain("#f0f2f5");
  });

  it("行内可点文字的着色走语义 token", () => {
    // T25 把弹窗的条目换成了 `EventRow`：**没有 `<a>` 了**，可点的东西是行尾那两颗按钮
    // （稍后 / 完成），原来的两条链接色断言（`:where(.rf-reminder-modal-list) a` 与 `a:hover`）
    // 因此指向了不存在的规则——守卫报的是"找不到选择器"，不是"颜色不对"。
    //
    // 保留意图、换掉载体：现在承担"可点文字"的是非 primary 按钮，它的颜色同样是三级灰里
    // 看不见的那一档（T25 已从 tertiary 提到 secondary），所以继续钉住这一条。
    expect(
      ruleBlock(css, ".rf-reminder-modal-list .rf-event-actions .ant-btn:not(.ant-btn-primary)"),
    ).toContain("var(--rf-text-secondary)");
    // 反向确认：弹窗里不该再出现裸 `<a>` 的旧规则，否则说明有人把链接加回来却没配色。
    expect(css).not.toContain(":where(.rf-reminder-modal-list) a");
  });

  it("标题图标与分隔线也不再写字面量颜色", () => {
    expect(ruleBlock(css, ":where(.rf-reminder-modal) .ant-modal-title .anticon")).toContain(
      "var(--rf-brand)",
    );
    expect(
      ruleBlock(css, ":where(.rf-reminder-modal-list) .ant-listy-item + .ant-listy-item"),
    ).toContain("var(--rf-border-subtle)");
  });
});
