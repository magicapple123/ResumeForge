// SPDX-License-Identifier: Apache-2.0
/** T32：统计口径含外部简历。
 *
 * 守三条界面契约（中文文案一律走 `t()`，不许在测试里写中文字面量）：
 *
 * 1. 「简历版本效果」那块柱图**标了「仅内部简历」**；
 * 2. 外部简历是**另一块**（独立标题 + 独立空态），id 与内部撞号也不会并进同一行；
 * 3. 口径图例写明「含外部简历」并把内部/外部/未关联三个数摊开；脏数据时未关联夹到 0。
 */
import { cleanup, render, screen } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { afterEach, describe, expect, it } from "vitest";
import { t } from "../../i18n";
import { analyticsDashboard } from "../../pages/analyticsTestFixtures";
import ResumeEffectBlock from "./ResumeEffectBlock";
import ResumeLinkLegend from "./ResumeLinkLegend";

function renderWithApp(node: React.ReactElement) {
  return render(<AntdApp>{node}</AntdApp>);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ResumeEffectBlock 的内外两套口径", () => {
  it("内部那块标「仅内部简历」，外部那块有独立标题", () => {
    renderWithApp(<ResumeEffectBlock data={analyticsDashboard()} />);

    expect(screen.getByText(t("analyticsPage.resumeEffect.internalOnly"))).toBeInTheDocument();
    expect(screen.getByText(t("analyticsPage.resumeEffect.externalTitle"))).toBeInTheDocument();
    expect(
      screen.getByText(t("analyticsPage.resumeEffect.externalDescription")),
    ).toBeInTheDocument();
  });

  it("内部与外部各自显示自己的行，两条不会因为 id 撞号而被并成一条", () => {
    renderWithApp(<ResumeEffectBlock data={analyticsDashboard()} />);

    // 夹具里内部与外部两份简历的 resume_id 都是 1——真实场景就是这样撞号的。
    // 内部标题会同时出现在柱图标签与下方数值行里，所以用 getAllByText。
    expect(screen.getAllByText("Backend v1").length).toBeGreaterThan(0);
    expect(screen.getByText("external-v1.pdf")).toBeInTheDocument();
    expect(
      screen.getByText(t("analyticsPage.resumeEffect.hint", { interview: 1, total: 3 })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t("analyticsPage.resumeEffect.hint", { interview: 1, total: 2 })),
    ).toBeInTheDocument();
  });

  it("没有外部关联时外部那块显示自己的空态，不影响内部柱图", () => {
    renderWithApp(<ResumeEffectBlock data={analyticsDashboard({ external_resume_effects: [] })} />);

    expect(screen.getByText(t("analyticsPage.resumeEffect.externalEmpty"))).toBeInTheDocument();
    expect(screen.getAllByText("Backend v1").length).toBeGreaterThan(0);
    // Q-21：外部只是卡片里的一小块，空态必须走 inline——不套带 192px 最小高度的
    // `.rf-state` 外壳，否则整张卡被这块空态撑出一道空白。
    const emptyText = screen.getByText(t("analyticsPage.resumeEffect.externalEmpty"));
    expect(emptyText.closest(".rf-state")).toBeNull();
  });

  it("图例是固定两列网格，顺序与柱图自上而下一致（Q-21）", () => {
    renderWithApp(<ResumeEffectBlock data={analyticsDashboard()} />);

    const legend = document.querySelector(".analytics-resume-effect-legend");
    if (!legend) throw new Error("legend container missing");
    // 网格容器里的条目顺序 = 柱图顺序（ranked 的渲染顺序），两者共用同一个数组。
    const names = Array.from(legend.children).map(
      (node) => node.querySelector("strong, .ant-typography strong")?.textContent ?? "",
    );
    expect(names.length).toBeGreaterThan(0);
    expect(names[0]).toBe("Backend v1");
  });

  it("内部与外部之间有一条分隔线，两块不合并（Q-21）", () => {
    renderWithApp(<ResumeEffectBlock data={analyticsDashboard()} />);

    const split = document.querySelector(".analytics-resume-effect-split");
    if (!split) throw new Error("split container missing");
    expect(split.contains(screen.getByText(t("analyticsPage.resumeEffect.externalTitle")))).toBe(
      true,
    );
    // 反证「合并成一张榜单」：外部标题不在内部图例容器里，内部图例也不含外部行。
    const legend = document.querySelector(".analytics-resume-effect-legend");
    expect(legend?.textContent ?? "").not.toContain("external-v1.pdf");
    // 柱图只有内部：这张卡里 role="img" 的图表恰好一张，且就是内部那张。
    expect(screen.getAllByRole("img", { name: t("analyticsPage.resumeEffect.title") }).length).toBe(
      1,
    );
  });
});

describe("ResumeLinkLegend 的口径图例", () => {
  it("写明「含外部简历」并给出内部/外部/未关联三个数", () => {
    renderWithApp(<ResumeLinkLegend data={analyticsDashboard()} />);

    expect(screen.getByText(t("analyticsPage.resumeLink.includesExternal"))).toBeInTheDocument();
    // 夹具：总投递 7、关联 3（内部 2 + 外部 1）→ 未关联 4。
    expect(
      screen.getByText(t("analyticsPage.resumeLink.legend", { internal: 2, external: 1, none: 4 })),
    ).toBeInTheDocument();
  });

  it("关联数大于总投递（历史脏数据）时未关联夹到 0，不渲染负数", () => {
    renderWithApp(
      <ResumeLinkLegend
        data={analyticsDashboard({ total_applications: 1, track_resume_linked_count: 2 })}
      />,
    );

    expect(
      screen.getByText(t("analyticsPage.resumeLink.legend", { internal: 2, external: 1, none: 0 })),
    ).toBeInTheDocument();
    expect(screen.queryByText(/-1/u)).toBeNull();
  });
});
