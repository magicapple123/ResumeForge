// SPDX-License-Identifier: Apache-2.0
/**
 * 面试录入区布局契约（2026-12 三页统一版式）。
 *
 * jsdom 不求值 antd 的 CSS-in-JS，也不会真的做布局；按项目惯例直接读样式文件原文，
 * 把"数值型视觉约定"钉在源码上：双栏骨架（左宽右窄）、右栏发丝线、材料两等列、
 * 窄屏塌一列，以及宽档的呼吸感。改了这些数就红，逼着同批重拍 1440/1280/1024/768/380
 * 的验收截图。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETUP_CARD_WIDE_MIN_WIDTH } from "../features/interview/useSetupCardWide";

declare const process: { cwd(): string };

function readStyle(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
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

const setupCss = readStyle("modules-interview-setup.css");
const interviewCss = readStyle("modules-interview.css");

describe("面试录入区双栏骨架（设定 / 复盘共用）", () => {
  it("桌面是「左宽右窄」两列，右栏固定 300–360，与左栏隔 28px", () => {
    const body = ruleBody(setupCss, ".interview-setup-body,\n.interview-review-body");
    expect(body, "样式表里找不到 .interview-setup-body / .interview-review-body").not.toBeNull();
    expect(body ?? "").toMatch(
      /grid-template-columns:\s*minmax\(0, 1fr\) clamp\(300px, 32%, 360px\)/,
    );
    expect(body ?? "").toMatch(/gap:\s*0 28px/);
    expect(body ?? "").toMatch(/align-items:\s*start/);
  });

  it("左栏纵向排列，右栏是一条发丝线 + 26px 内边距", () => {
    const main = ruleBody(setupCss, ".interview-setup-main,\n.interview-review-main");
    expect(main).not.toBeNull();
    expect(main ?? "").toMatch(/display:\s*flex/);
    expect(main ?? "").toMatch(/flex-direction:\s*column/);

    const side = ruleBody(setupCss, ".interview-setup-side,\n.interview-review-side");
    expect(side).not.toBeNull();
    expect(side ?? "").toMatch(/padding-left:\s*26px/);
    expect(side ?? "").toMatch(/border-left:\s*1px solid/);
  });

  it("材料两等列、各自按内容高度排，不再跨栅格行", () => {
    const body = ruleBody(setupCss, ".interview-setup-materials");
    expect(body, "样式表里找不到 .interview-setup-materials").not.toBeNull();
    expect(body ?? "").toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(body ?? "").toMatch(/align-items:\s*start/);
    expect(body ?? "").not.toMatch(/grid-column/);
  });

  it("材料块 / 侧栏字段 / 考察重点的 Form.Item 下边距归零（否则与外层 gap 叠成双倍）", () => {
    const body = ruleBody(
      setupCss,
      ".interview-setup-materials .ant-form-item,\n.interview-setup-side-fields .ant-form-item,\n.interview-setup-focus",
    );
    expect(body, "样式表里找不到材料块与侧栏字段的 Form.Item 规则").not.toBeNull();
    expect(body ?? "").toMatch(/margin-bottom:\s*0/);
  });

  it("窄屏（≤1092）收成一列，右栏改上边框", () => {
    const at = setupCss.indexOf("@media (max-width: 1092px)");
    expect(at).toBeGreaterThan(-1);
    const narrow = setupCss.slice(at);
    expect(narrow).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
    expect(narrow).toMatch(/border-top:\s*1px solid/);
    expect(narrow).toMatch(/border-left:\s*0/);
  });

  it("手机档（≤767）材料两列也收成一列", () => {
    const at = setupCss.indexOf("@media (max-width: 767px)");
    expect(at).toBeGreaterThan(-1);
    expect(setupCss.slice(at)).toMatch(/\.interview-setup-materials/);
    expect(setupCss.slice(at)).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
  });

  it("五种面试官风格横向等宽排列，名称不换行", () => {
    const group = ruleBody(setupCss, ".interview-setup-style .ant-segmented-group");
    const label = ruleBody(setupCss, ".interview-setup-style .ant-segmented-item-label");

    expect(group).toMatch(/display:\s*flex/);
    expect(group).toMatch(/width:\s*100%/);
    expect(ruleBody(setupCss, ".interview-setup-style .ant-segmented-item")).toMatch(
      /flex:\s*1 1 0/,
    );
    expect(ruleBody(setupCss, ".interview-setup-style .ant-segmented-item")).toMatch(
      /min-width:\s*0/,
    );
    expect(label).toMatch(/white-space:\s*nowrap/);
    expect(label).toMatch(/font-size:\s*12px/);
  });

  it("旧结构规则已全部删除（纵向 stack / 4 列字段 / 人设两列 / 浮层开关）", () => {
    for (const selector of [
      ".interview-setup-stack",
      ".interview-setup-fields",
      ".interview-setup-persona {",
      ".interview-setup-hint",
      ".interview-setup-rounds-hint",
      ".interview-job-link-hint",
    ]) {
      expect(ruleBody(setupCss, selector.replace(" {", ""))).toBeNull();
      expect(setupCss).not.toContain(selector);
    }
    expect(setupCss).not.toMatch(/--material-switch-w/);
    expect(setupCss).not.toContain("interview-material-source--inline");
    expect(interviewCss).not.toMatch(/\.interview-setup-grid\s*\{/);
    expect(interviewCss).not.toMatch(/\.interview-setup-hint\s*\{/);
  });
});

/**
 * 面试复盘录入区：左边大问题框（含示例与字数），右边岗位/简历/分析。
 */
describe("面试复盘录入区（2026-12）", () => {
  it("问题标题旁放示例操作，字数贴在框内右下角", () => {
    const question = ruleBody(setupCss, ".interview-review-question") ?? "";
    expect(question).toMatch(/flex-direction:\s*column/);
    // 左列吃满卡高（右栏决定卡片多高），框下面不留空白。
    expect(question).toMatch(/flex:\s*1\s+1\s+auto/);
    const textarea = ruleBody(setupCss, ".interview-review-question textarea") ?? "";
    expect(textarea).toMatch(/min-height:\s*132px/);
    expect(textarea).toMatch(/height:\s*100%/);
    const head = ruleBody(setupCss, ".interview-review-question-head") ?? "";
    expect(head).toMatch(/display:\s*flex/);
    expect(head).toMatch(/justify-content:\s*space-between/);
    // 字数在**框内**右下角：锚点容器定位 + 计数绝对定位（框外那一行会让左列白白高一截）。
    expect(ruleBody(setupCss, ".interview-review-question-box") ?? "").toMatch(
      /position:\s*relative/,
    );
    const counter = ruleBody(setupCss, ".interview-review-counter") ?? "";
    expect(counter).toMatch(/position:\s*absolute/);
    expect(counter).toMatch(/right:\s*\d+px/);
    expect(counter).toMatch(/bottom:\s*\d+px/);
  });

  it("右栏主操作竖排占满一列（窄栏里横排会把按钮压成半截）", () => {
    expect(setupCss).toMatch(/\.interview-review-actions \{[^}]*flex-direction:\s*column/s);
  });
});

/**
 * 06 宽屏比例：卡片铺满父容器，宽档松间距；阈值（900px）必须与
 * `features/interview/useSetupCardWide.ts` 的 JS 常量逐值相等。
 */
describe("面试设定卡宽屏比例（06）", () => {
  it("卡片铺满父容器（不限宽、不居中），并按自身宽度建具名容器查询上下文", () => {
    const body = ruleBody(setupCss, ".interview-setup-card");
    expect(body, "样式表里找不到 .interview-setup-card").not.toBeNull();
    expect(body ?? "").not.toMatch(/max-width/);
    expect(body ?? "").not.toMatch(/margin-inline:\s*auto/);
    expect(body ?? "").toMatch(/width:\s*100%/);
    expect(body ?? "").toMatch(/container-type:\s*inline-size/);
    expect(body ?? "").toMatch(/container-name:\s*rf-setup-card/);
    expect(setupCss).toMatch(
      new RegExp(`@container rf-setup-card \\(min-width: ${SETUP_CARD_WIDE_MIN_WIDTH}px\\)`),
    );
  });

  it("全表不再有 1200px 限宽锚点（注释里解释旧口径的部分不算规则）", () => {
    const declarations = setupCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toMatch(/max-width:\s*1200px/);
    expect(declarations).not.toMatch(/margin-inline:\s*auto/);
  });

  it("宽档：内边距 26px、区块间距 16px、右栏 30px、人设约三行、按钮独立成块", () => {
    const wideAt = setupCss.indexOf("@container rf-setup-card");
    expect(wideAt).toBeGreaterThan(-1);
    const wide = setupCss.slice(wideAt);

    expect(ruleBody(wide, ".interview-setup-card .ant-card-body") ?? "").toMatch(/padding:\s*26px/);
    expect(
      ruleBody(
        wide,
        ".interview-setup-main,\n  .interview-review-main,\n  .interview-setup-side,\n  .interview-review-side",
      ) ?? "",
    ).toMatch(/gap:\s*16px/);
    expect(wide).toMatch(/padding-left:\s*30px/);
    expect(ruleBody(wide, ".interview-setup-persona-field textarea") ?? "").toMatch(
      /min-height:\s*84px/,
    );
    const actions =
      ruleBody(setupCss, ".interview-setup-actions,\n.interview-review-actions") ?? "";
    expect(actions).toMatch(/border-top:\s*1px solid/);
    expect(actions).toMatch(/padding-top:\s*14px/);
  });

  it("紧凑档数值一字未动（16px 内边距 / 14px 区块间距仍是最先命中的那条）", () => {
    expect(ruleBody(setupCss, ".interview-setup-card .ant-card-body") ?? "").toMatch(
      /padding:\s*16px/,
    );
    expect(ruleBody(setupCss, ".interview-setup-main,\n.interview-review-main") ?? "").toMatch(
      /gap:\s*14px/,
    );
    const wideAt = setupCss.indexOf("@container rf-setup-card");
    expect(setupCss.indexOf(".interview-setup-card .ant-card-body {")).toBeLessThan(wideAt);
    expect(setupCss.indexOf(".interview-setup-main,")).toBeLessThan(wideAt);
  });
});
