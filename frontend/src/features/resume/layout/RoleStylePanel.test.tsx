// SPDX-License-Identifier: Apache-2.0
/**
 * 角色面板：三层范围里的"同类段落"那一层。
 * 守三件事：来源标签三态、写 roles 域不伤其它键、目录缺基准时如实说明。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../../i18n";
import { TEMPLATE_CATALOG } from "../../../test/resumeFixtures";
import type { ResumeLayout, ResumeTemplateCatalog } from "../../../types";
import { makePreviewRef } from "./ResumeLayoutControls.testkit";
import RoleStylePanel from "./RoleStylePanel";

const LAYOUT: ResumeLayout = {
  template: "classic",
  format_name: "",
  page_limit: 1,
  font_scale: "standard",
  format_config: { accent: "#123456" },
};

const STYLE_CATALOG = {
  ...TEMPLATE_CATALOG,
  role_fields: [
    {
      role: "name",
      label_key: "typography.role.name",
      props: ["font_scale", "color", "bold", "letter_spacing"],
    },
    {
      role: "section_title",
      label_key: "typography.role.section_title",
      props: ["font_scale", "color", "bold"],
    },
    {
      role: "entry_title",
      label_key: "typography.role.entry_title",
      props: ["font_scale", "color", "bold"],
    },
    {
      role: "body",
      label_key: "typography.role.body",
      props: ["line_height", "bullet", "indent", "bold"],
    },
    { role: "meta", label_key: "typography.role.meta", props: ["font_scale", "bold"] },
  ],
  template_role_defaults: {
    classic: {
      // ISSUE-005：模板 CSS 默认粗体的三个角色由后端下发 bold: true；body 等不带 bold。
      name: { font_scale: 1.86, bold: true },
      section_title: { font_scale: 1.14, bold: true },
      entry_title: { font_scale: 1.07, bold: true },
      body: { font_scale: 1, line_height: 1.7, bullet: "dot", indent: 0 },
    },
  },
} as unknown as ResumeTemplateCatalog;

function renderPanel(
  props: Partial<ComponentProps<typeof RoleStylePanel>> = {},
  onChange = vi.fn(),
) {
  render(
    <AntdApp>
      <RoleStylePanel layout={LAYOUT} catalog={STYLE_CATALOG} onChange={onChange} {...props} />
    </AntdApp>,
  );
  return onChange;
}

function lastLayout(onChange: ReturnType<typeof vi.fn>): ResumeLayout {
  const calls = onChange.mock.calls;
  return calls[calls.length - 1]?.[0] as ResumeLayout;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("RoleStylePanel", () => {
  it("未设置过时显示来自模板，并给出模板基准值", () => {
    renderPanel({ defaultOpenRoles: ["name"] });
    // 每个属性行都有一枚来源胶囊：至少出现一次即可（数量随属性表变化）。
    expect(screen.getAllByText(t("typography.source.template")).length).toBeGreaterThan(0);
    // classic 的姓名基准 1.86 来自 template_role_defaults，不是前端写死的数字。
    // R-34B 起未覆盖 = 继承态：输入框留空、尾部写「继承模板」，基准值落在滑杆的停靠位置。
    const row = screen.getByTestId("style-row-name-font_scale");
    expect(within(row).getByRole("slider")).toHaveAttribute("aria-valuenow", "1.86");
    expect(within(row).getByText(t("typography.row.inherited"))).toBeInTheDocument();
  });

  it("记住上次展开的角色：重新打开时不回到默认的姓名+正文", () => {
    // 直接写一份"上次只开着正文"的偏好：模拟用户上次点到这儿就关了制作台。
    window.localStorage.setItem("resumeforge.typography.openRoles.v1", JSON.stringify(["body"]));
    renderPanel({ defaultOpenRoles: ["name", "body"] });
    expect(screen.queryByTestId("style-row-name-font_scale")).toBeNull();
    expect(screen.getByTestId("style-row-body-line_height")).toBeInTheDocument();
  });

  it("点角色标题会改写偏好（写给下次打开）", () => {
    renderPanel({ defaultOpenRoles: ["name"] });
    const header = screen.getByText(t("typography.role.name")).closest(".ant-collapse-header");
    if (!header) throw new Error("role header not found");
    fireEvent.click(header);
    const stored = window.localStorage.getItem("resumeforge.typography.openRoles.v1");
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored as string)).not.toContain("name");
  });

  it("改一个角色属性只写 roles 域，其它覆盖原样保留", async () => {
    const onChange = renderPanel({ defaultOpenRoles: ["name"] });
    fireEvent.click(
      screen.getByRole("button", {
        name: t("typography.row.increaseAria", { label: t("typography.prop.font_scale") }),
      }),
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    // 显示值 +0.02 是"生效比例"；落库要除回模板基准（1.86），否则后端会再乘一次。
    expect(lastLayout(onChange).format_config).toEqual({
      accent: "#123456",
      roles: { version: 1, name: { font_scale: 1.0108 } },
    });
  });

  it("已有角色覆盖时来源变成同类段落已调整，恢复后角色键消失", async () => {
    const layout = {
      ...LAYOUT,
      format_config: {
        accent: "#123456",
        roles: { version: 1, body: { bullet: "dash" } },
      },
    } as unknown as ResumeLayout;
    const onChange = renderPanel({ layout, defaultOpenRoles: ["body"] });
    expect(await screen.findByText(t("typography.source.role"))).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: t("workbench.param.restoreToOpenedAria", {
          label: t("typography.prop.bullet"),
        }),
      }),
    );
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastLayout(onChange).format_config).toEqual({ accent: "#123456" });
  });

  it("拖动时的探针按 data-role 选择器注入预览", () => {
    const { ref, setLiveProbe } = makePreviewRef();
    renderPanel({ defaultOpenRoles: ["name"], previewRef: ref });
    fireEvent.click(
      screen.getByRole("button", {
        name: t("typography.row.increaseAria", { label: t("typography.prop.font_scale") }),
      }),
    );
    expect(setLiveProbe).toHaveBeenCalledWith(
      `  [data-role="name"] { font-size: calc(var(--fs) * 1.01075 * 1.86) !important; }`,
    );
  });

  it("目录没下发模板基准时明确提示起点为中性值", () => {
    renderPanel({ catalog: TEMPLATE_CATALOG, defaultOpenRoles: ["name"] });
    expect(screen.getByText(t("typography.catalog.missing"))).toBeInTheDocument();
  });

  it("六个角色的折叠头都带一句「控制纸面哪里」，收起态也可见", () => {
    // 只展开姓名：其余五个仍要在**收起**状态下看得到说明——
    // 它们写的是"这一组调纸面哪一块"，不是展开后才需要的信息。
    renderPanel({ defaultOpenRoles: ["name"] });
    for (const hint of [
      "typography.role.hint.name",
      "typography.role.hint.section_title",
      "typography.role.hint.entry_title",
      "typography.role.hint.body",
      "typography.role.hint.meta",
      "typography.role.hint.field_label",
    ] as const) {
      expect(screen.getByText(t(hint))).toBeInTheDocument();
    }
    // 角色名仍是独立元素（第二行没有把它并进同一段文本，按名字取到的仍是那个节点）。
    expect(screen.getByText(t("typography.role.field_label"))).toBeInTheDocument();
  });

  it("模板默认粗体的三个角色：加粗开关为开且来源来自模板；关闭写 bold:false（ISSUE-005）", async () => {
    const onChange = renderPanel({
      defaultOpenRoles: ["name", "section_title", "entry_title", "body", "meta"],
    });
    const boldLabel = t("typography.prop.bold");
    for (const role of ["name", "section_title", "entry_title"] as const) {
      const row = screen.getByTestId(`style-row-${role}-bold`);
      expect(within(row).getByRole("switch", { name: boldLabel })).toBeChecked();
      expect(within(row).getByText(t("typography.source.template"))).toBeInTheDocument();
    }
    // 其它角色（正文 / 元信息）模板默认不粗：开关关闭，仍显示来自模板。
    for (const role of ["body", "meta"] as const) {
      const row = screen.getByTestId(`style-row-${role}-bold`);
      expect(within(row).getByRole("switch", { name: boldLabel })).not.toBeChecked();
      expect(within(row).getByText(t("typography.source.template"))).toBeInTheDocument();
    }

    // 手动关闭条目标题加粗：写显式 bold:false（不是删键），来源变为「同类段落已调整」。
    const entryRow = screen.getByTestId("style-row-entry_title-bold");
    fireEvent.click(within(entryRow).getByRole("switch", { name: boldLabel }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(lastLayout(onChange).format_config).toEqual({
      accent: "#123456",
      roles: { version: 1, entry_title: { bold: false } },
    });
  });
});
