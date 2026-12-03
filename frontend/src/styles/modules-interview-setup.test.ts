// SPDX-License-Identifier: Apache-2.0
/**
 * 面试设定卡布局契约（第 8 条，2026-11-10）。
 *
 * jsdom 不求值 antd 的 CSS-in-JS，也不会真的做布局；按项目惯例直接读样式文件原文，
 * 把"数值型视觉约定"钉在源码上：外层纵向 stack、4 字段 4 等列 + 容器查询分档、
 * 网格内 Form.Item 外边距归零、材料行 align-items: start。改了这些数就红，逼着同批
 * 重拍 1440/1280/1024/768/380 的验收截图。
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

describe("面试设定卡布局（第 8 条）", () => {
  it("外层是纵向 stack，并在这一层建容器查询上下文", () => {
    const body = ruleBody(setupCss, ".interview-setup-stack");
    expect(body, "样式表里找不到 .interview-setup-stack").not.toBeNull();
    expect(body ?? "").toMatch(/display:\s*flex/);
    expect(body ?? "").toMatch(/flex-direction:\s*column/);
    // #21 紧凑档：块间距收成 8px（配合卡片内边距与标签间距一并收紧）。
    expect(body ?? "").toMatch(/gap:\s*8px/);
    expect(body ?? "").toMatch(/container-type:\s*inline-size/);
  });

  it("4 个字段的网格宽屏正好 4 等列，且 align-items: start", () => {
    const body = ruleBody(setupCss, ".interview-setup-fields");
    expect(body, "样式表里找不到 .interview-setup-fields").not.toBeNull();
    expect(body ?? "").toMatch(/grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
    expect(body ?? "").toMatch(/align-items:\s*start/);
  });

  it("容器宽度分档：760px 两列、440px 一列", () => {
    expect(setupCss).toMatch(/@container \(max-width: 760px\)/);
    expect(setupCss).toMatch(/@container \(max-width: 440px\)/);
    const twoColAt = setupCss.indexOf("@container (max-width: 760px)");
    const fourColAt = setupCss.indexOf("@container (max-width: 440px)");
    expect(twoColAt).toBeGreaterThan(-1);
    expect(fourColAt).toBeGreaterThan(twoColAt);
    const twoCol = setupCss.slice(twoColAt, fourColAt);
    expect(twoCol).toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(twoCol).toMatch(/row-gap:\s*16px/);
    const oneCol = setupCss.slice(fourColAt);
    expect(oneCol).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\)/);
  });

  it("网格内 Form.Item 外边距归零（否则与 stack 的 gap 叠成双倍间距）", () => {
    const body = ruleBody(setupCss, ".interview-setup-fields .ant-form-item");
    expect(body, "样式表里找不到字段网格的 Form.Item 规则").not.toBeNull();
    expect(body ?? "").toMatch(/margin-bottom:\s*0/);
  });

  it("材料行两列各自按内容高度排，不再跨栅格行", () => {
    const body = ruleBody(setupCss, ".interview-setup-materials");
    expect(body, "样式表里找不到 .interview-setup-materials").not.toBeNull();
    expect(body ?? "").toMatch(/align-items:\s*start/);
    expect(body ?? "").not.toMatch(/grid-column/);
  });

  it("材料块的 Form.Item 下边距归零（漏了会与外层 gap 叠成 40px）", () => {
    const body = ruleBody(setupCss, ".interview-setup-materials .ant-form-item");
    expect(body, "样式表里找不到材料块的 Form.Item 规则").not.toBeNull();
    expect(body ?? "").toMatch(/margin-bottom:\s*0/);
  });

  it("风格与人设并列两列，窄容器塌成一列（第 2 条）", () => {
    const body = ruleBody(setupCss, ".interview-setup-persona");
    expect(body, "样式表里找不到 .interview-setup-persona").not.toBeNull();
    expect(body ?? "").toMatch(/display:\s*grid/);
    expect(body ?? "").toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(body ?? "").toMatch(/align-items:\s*start/);
    // 旧的纵向 flex 与两条 margin 规则必须消失，否则右列会被顶下去。
    expect(setupCss).not.toMatch(/\.interview-setup-persona \{[^}]*flex-direction:\s*column/);
    expect(setupCss).not.toMatch(/\.interview-setup-persona \.ant-form-item:last-child/);
    // 塌一列用容器查询，与字段网格同一档（760px），不另起媒体查询。
    expect(setupCss).toMatch(
      /@container \(max-width: 760px\)[^}]*\{[^}]*\.interview-setup-persona[^}]*minmax\(0, 1fr\)/s,
    );
  });

  it("旧主栅格规则已删除；独立提示行与轮数说明行都已移除（收进标签旁 ⓘ）", () => {
    expect(interviewCss).not.toMatch(/\.interview-setup-grid\s*\{/);
    expect(interviewCss).not.toMatch(/\.interview-setup-hint\s*\{/);
    expect(ruleBody(setupCss, ".interview-setup-hint")).toBeNull();
    expect(ruleBody(setupCss, ".interview-setup-rounds-hint")).toBeNull();
  });
});

/**
 * 06 宽屏比例：卡片铺满父容器，宽档松间距 / 三行人设 / 独立按钮区。
 *
 * 阈值（900px）必须与 `features/interview/useSetupCardWide.ts` 的 JS 常量逐值相等——
 * 间距走 CSS 容器查询、控件尺寸走 JS（antd 的 controlHeight 是 CSS-in-JS token），
 * 两边不同步就会出现"间距是宽档、控件还是小尺寸"的错位。
 */
describe("面试设定卡宽屏比例（06）", () => {
  it("卡片铺满父容器（不限宽、不居中），并按自身宽度建具名容器查询上下文", () => {
    const body = ruleBody(setupCss, ".interview-setup-card");
    expect(body, "样式表里找不到 .interview-setup-card").not.toBeNull();
    // 2026-12 第 6 条：宽屏两侧的大片留白来自 1200px 限宽 + 居中，两条都必须消失。
    expect(body ?? "").not.toMatch(/max-width/);
    expect(body ?? "").not.toMatch(/margin-inline:\s*auto/);
    expect(body ?? "").not.toMatch(/margin:\s*[^;]*auto/);
    // 显式写满宽：父级将来变成 flex / grid 时块级子元素不会退回按内容收缩。
    expect(body ?? "").toMatch(/width:\s*100%/);
    expect(body ?? "").toMatch(/container-type:\s*inline-size/);
    expect(body ?? "").toMatch(/container-name:\s*rf-setup-card/);
    // 阈值与 JS 侧同一个数。
    expect(setupCss).toMatch(
      new RegExp(`@container rf-setup-card \\(min-width: ${SETUP_CARD_WIDE_MIN_WIDTH}px\\)`),
    );
  });

  it("全表不再有 1200px 限宽锚点（注释里解释旧口径的部分不算规则）", () => {
    // 注释里保留着"旧规则曾是 1200px 居中"的说明，断言只看声明部分。
    const declarations = setupCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toMatch(/max-width:\s*1200px/);
    expect(declarations).not.toMatch(/margin-inline:\s*auto/);
  });

  it("宽档：内边距 26px、区块间距 18px、三行人设、按钮独立成块", () => {
    const wideAt = setupCss.indexOf("@container rf-setup-card");
    expect(wideAt).toBeGreaterThan(-1);
    const wide = setupCss.slice(wideAt);

    expect(ruleBody(wide, ".interview-setup-card .ant-card-body") ?? "").toMatch(/padding:\s*26px/);
    expect(ruleBody(wide, ".interview-setup-stack") ?? "").toMatch(/gap:\s*18px/);
    expect(ruleBody(wide, ".interview-setup-persona textarea") ?? "").toMatch(/min-height:\s*84px/);
    const actions = ruleBody(wide, ".interview-setup-actions") ?? "";
    expect(actions).toMatch(/padding-top:\s*16px/);
    expect(actions).toMatch(/border-top:\s*1px solid/);
  });

  it("紧凑档数值一字未动（16px 内边距 / 8px 区块间距仍是最先命中的那条）", () => {
    // 基础块在宽档之前，窄窗口（< 900px）拿到的仍是这两条。
    expect(ruleBody(setupCss, ".interview-setup-card .ant-card-body") ?? "").toMatch(
      /padding:\s*16px/,
    );
    expect(ruleBody(setupCss, ".interview-setup-stack") ?? "").toMatch(/gap:\s*8px/);
    const wideAt = setupCss.indexOf("@container rf-setup-card");
    expect(setupCss.indexOf(".interview-setup-card .ant-card-body {")).toBeLessThan(wideAt);
    expect(setupCss.indexOf(".interview-setup-stack {")).toBeLessThan(wideAt);
  });
});
