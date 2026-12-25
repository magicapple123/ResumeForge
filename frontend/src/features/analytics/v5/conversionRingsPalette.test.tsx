// SPDX-License-Identifier: Apache-2.0
/**
 * 阶段转化环「色槽真的被组件引用」运行时断言（ISSUE-022 P1-12 补强）。
 *
 * 起因：旧 `stagePalette.test.tsx` 里对 FunnelChart 阶段色的渲染断言随旧图表退役被删，
 * 只剩「CSS 文本里定义了四个变量」的静态检查——CSS 定义了变量但组件没引用也能蒙混过关。
 * 这里渲染真实的 `ConversionRings`，断言：
 * 1. 四张 KPI 卡的 `--tone` 依次绑定 `--rf-analytics-blue/teal/purple/green`；
 * 2. 每张卡都在 `.gauge` 里渲染 `.ring-track` 与 `.ring-progress` 两个圆环；
 * 3. 展开某张卡的说明条 `.rf-explain` 也把 `--tone` 绑到同一槽位；
 * 4. 样式表里 `.rv .gauge` 的 `color: var(--tone)` 与 `.rv .ring-track/.ring-progress` 的
 *    `stroke: currentColor` 把槽位色传导入描边（变量 → 组件内联 → 圆环描边整条链路闭合）。
 */
// @ts-expect-error Node 内置模块：@types/node 未安装，但 vitest 运行在 Node 里。
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../../i18n";
import { analyticsDashboard } from "../../../pages/analyticsTestFixtures";
import AnalyticsV5 from "./AnalyticsV5";
import { TONE_VARS } from "./format";

declare const process: { cwd(): string };

function readStyle(name: string): string {
  return readFileSync([process.cwd(), "src", "styles", name].join("/"), "utf8");
}

function renderV5() {
  return render(
    <AntdApp>
      <MemoryRouter>
        <AnalyticsV5 data={analyticsDashboard()} onGoalSaved={() => undefined} />
      </MemoryRouter>
    </AntdApp>,
  );
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ConversionRings 阶段色槽引用", () => {
  it("四张 KPI 卡依次把 --tone 绑到蓝/青/紫/绿四个槽位，并各渲染一对圆环", () => {
    const { container } = renderV5();
    const cards = [...container.querySelectorAll<HTMLElement>(".rv .rf-kpi")];
    expect(cards).toHaveLength(TONE_VARS.length);
    expect(TONE_VARS).toEqual([
      "--rf-analytics-blue",
      "--rf-analytics-teal",
      "--rf-analytics-purple",
      "--rf-analytics-green",
    ]);
    cards.forEach((card, index) => {
      expect(card.style.getPropertyValue("--tone")).toBe(`var(${TONE_VARS[index]})`);
      expect(card.querySelectorAll(".gauge .ring-track")).toHaveLength(1);
      expect(card.querySelectorAll(".gauge .ring-progress")).toHaveLength(1);
      expect(card.querySelector(".rf-stage")?.textContent ?? "").not.toBe("");
    });
  });

  it("逐张展开说明条，.rf-explain 的 --tone 与该卡同一槽位", async () => {
    const { container } = renderV5();
    const cards = [...container.querySelectorAll<HTMLElement>(".rv .rf-kpi")];
    for (let index = 0; index < cards.length; index += 1) {
      fireEvent.click(cards[index]);
      const panel = await screen.findByRole("status");
      expect(panel.className).toContain("rf-explain");
      expect(panel.style.getPropertyValue("--tone")).toBe(`var(${TONE_VARS[index]})`);
      expect(panel.textContent).toContain(t("analyticsPage.v5.ring.explainTail"));
      fireEvent.click(cards[index]);
      expect(screen.queryByRole("status")).toBeNull();
    }
  });

  it("样式表把 --tone 接到 .gauge 的 color 与圆环的 currentColor 描边", () => {
    const base = readStyle("analytics-v5-base.css");
    expect(base).toMatch(/\.rv \.gauge\s*\{[^}]*color:\s*var\(--tone\);/);
    expect(base).toMatch(/\.rv \.ring-track\s*\{[^}]*stroke:\s*currentColor;/);
    expect(base).toMatch(/\.rv \.ring-progress\s*\{[^}]*stroke:\s*currentColor;/);
    expect(base).toMatch(/\.rv \.rf-explain\s*\{[^}]*var\(--tone\)/);
    for (const tone of TONE_VARS) {
      expect(base).toContain(`${tone}:`);
    }
    expect(base).toContain('[data-theme="dark"] .rv');
  });
});
