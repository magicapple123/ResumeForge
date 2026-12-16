// SPDX-License-Identifier: Apache-2.0
/**
 * #7：字段右键「调整排版」浮层。
 *
 * 判据（执行手册 B3）：右键正文 → 浮层标题按位置自动推断；**无范围选择器**；
 * 改动走 layout 通道（onLayoutChange），不碰 document（正文回流口）。
 */

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ChipStylePopover, { type ChipStylePopoverState } from "./ChipStylePopover";
import { DocumentExpandContext } from "./documentExpandContext";
import type { ResumeDocument, ResumeEntry, ResumeSection } from "../../../types/resumeDocument";
import type { ResumeLayout, ResumeTemplateCatalog } from "../../../types";
import { defaultSectionLayout } from "../document";
import I18nProvider from "../../../i18n/I18nProvider";
import { t } from "../../../i18n";

const { mockedUseTemplateCatalog } = vi.hoisted(() => ({ mockedUseTemplateCatalog: vi.fn() }));
vi.mock("../../../hooks/useResumeTemplateCatalog", () => ({
  useResumeTemplateCatalog: mockedUseTemplateCatalog,
}));

beforeEach(() => {
  mockedUseTemplateCatalog.mockReset();
  // 默认：目录未返回（等价旧测试的"缺省 catalog"），浮层按中性兜底渲染。
  mockedUseTemplateCatalog.mockReturnValue({ catalog: undefined });
});

/** ISSUE-005：模板 CSS 默认粗体的角色（entry_title 等）由目录下发 bold: true。 */
const BOLD_CATALOG = {
  template_role_defaults: {
    classic: {
      entry_title: { font_scale: 1.07, bold: true },
      body: { font_scale: 1 },
    },
  },
} as unknown as ResumeTemplateCatalog;

vi.mock("../../profile/library/fieldPlacement", () => ({
  useFieldPlacementCatalog: () => ({ catalog: null }),
}));

const STATE: ChipStylePopoverState = {
  path: "education.ob_entry001.ob_item0001",
  x: 40,
  y: 60,
};

function makeDoc(): ResumeDocument {
  const item = {
    kind: "field" as const,
    id: "ob_item0001",
    key: "school",
    label: "",
    value: "Tsinghua University",
    placement: "title" as const,
    format: "text" as const,
    wrap: "none" as const,
    show_label: false,
    solo: false,
    source: null,
    body_style: "bullet" as const,
  };
  const entry: ResumeEntry = {
    id: "ob_entry001",
    hidden: false,
    lock_content: false,
    lock_layout: false,
    layout: { head: "split" },
    items: [item],
  };
  const section: ResumeSection = {
    key: "education",
    title: "",
    kind: "entries",
    layout: defaultSectionLayout(),
    entries: [entry],
  };
  return {
    language: "zh-CN",
    header: { items: [] },
    sections: [section],
  } as unknown as ResumeDocument;
}

function makeLayout(): ResumeLayout {
  return {
    template: "classic",
    font_scale: "standard",
    format_config: {},
  } as unknown as ResumeLayout;
}

function renderPopover(catalog?: ResumeTemplateCatalog) {
  const onLayoutChange = vi.fn();
  render(
    <I18nProvider>
      <DocumentExpandContext.Provider
        value={{ expandedPath: null, toggleExpand: () => {}, setExpanded: () => {} }}
      >
        <ChipStylePopover
          state={STATE}
          document={makeDoc()}
          layout={makeLayout()}
          catalog={catalog}
          onClose={() => {}}
          onLayoutChange={onLayoutChange}
        />
      </DocumentExpandContext.Provider>
    </I18nProvider>,
  );
  return { onLayoutChange };
}

function renderWith(state: ChipStylePopoverState, layout: ResumeLayout) {
  const onLayoutChange = vi.fn();
  render(
    <I18nProvider>
      <DocumentExpandContext.Provider
        value={{ expandedPath: null, toggleExpand: () => {}, setExpanded: () => {} }}
      >
        <ChipStylePopover
          state={state}
          document={makeDoc()}
          layout={layout}
          onClose={() => {}}
          onLayoutChange={onLayoutChange}
        />
      </DocumentExpandContext.Provider>
    </I18nProvider>,
  );
  return { onLayoutChange };
}

describe("ChipStylePopover（#7 排版并入右键）", () => {
  it("范围按右键命中的位置自动推断（title → 条目标题），且无范围选择器", () => {
    renderPopover();
    // 判据：浮层没有「作用范围」切换（锁定为推断值）——范围块整体不渲染。
    const scopeBlock = globalThis.document.querySelector('[data-entry-style-scope="1"]');
    expect(scopeBlock).toBeNull();
    // 头部：调整排版 + 目标名截断 + 范围胶囊；aria-label 仍带范围名。
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-label") ?? "").toContain(
      t("typography.entryStyle.scope.field"),
    );
    expect(screen.getByText(t("document.editor.styleEntry"), { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Tsinghua University")).toBeInTheDocument();
    expect(
      screen.getByText(t("typography.entryStyle.scope.field"), { exact: true }),
    ).toBeInTheDocument();
    expect(screen.queryByText(t("typography.object.levelHint"))).toBeNull();
  });

  it("无覆盖时恢复按钮置灰（改动走 layout 通道由其余用例覆盖）", () => {
    renderPopover();
    const restore = screen
      .getAllByRole("button")
      .find((button) => (button.textContent ?? "").includes("恢复"));
    expect(restore).toBeDefined();
    expect(restore).toBeDisabled();
  });

  it("layout 通道缺省时不渲染浮层（旧宿主/测试不受影响）", () => {
    render(
      <I18nProvider>
        <ChipStylePopover state={STATE} document={makeDoc()} layout={null} onClose={() => {}} />
      </I18nProvider>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it('字段路径 → 只改这个字段：清空的是 object_roles["<路径>:<角色>"]', () => {
    const key = "education.ob_entry001.ob_item0001:entry_title";
    const layout = {
      template: "classic",
      font_scale: "standard",
      format_config: { object_roles: { [key]: { color: "#c0392b" } } },
    } as unknown as ResumeLayout;
    const { onLayoutChange } = renderWith(STATE, layout);

    fireEvent.click(
      screen.getByRole("button", {
        name: t("typography.entryStyle.restore", {
          scope: t("typography.entryStyle.scope.field"),
        }),
      }),
    );

    const next = onLayoutChange.mock.calls[0][0] as ResumeLayout;
    expect(next.format_config?.object_roles ?? {}).not.toHaveProperty(key);
  });

  it("条目行路径（「排版整条…」）→ 整条范围，清空的是 objects[<entryId>]", () => {
    const layout = {
      template: "classic",
      font_scale: "standard",
      format_config: { objects: { ob_entry001: { color: "#c0392b" } } },
    } as unknown as ResumeLayout;
    const { onLayoutChange } = renderWith({ ...STATE, path: "education.ob_entry001" }, layout);

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-label") ?? "").toContain(
      t("typography.entryStyle.scope.object"),
    );
    fireEvent.click(screen.getByRole("button", { name: t("typography.object.clear") }));

    const next = onLayoutChange.mock.calls[0][0] as ResumeLayout;
    const objects = next.format_config?.objects ?? {};
    // 关键：写的是条目 id，不是 "education.ob_entry001" 这种没人读的路径键。
    expect(objects).not.toHaveProperty("ob_entry001");
    expect(objects).not.toHaveProperty("education.ob_entry001");
  });
});

describe("ChipStylePopover · ISSUE-005 模板默认字重", () => {
  it("宿主没传 catalog（制作台中栏 DocumentEditor 路径）时自行取模板目录：条目标题加粗默认开且来自模板", async () => {
    mockedUseTemplateCatalog.mockReturnValue({ catalog: BOLD_CATALOG });
    renderPopover();

    const boldSwitch = screen.getByRole("switch", { name: t("typography.prop.bold") });
    await waitFor(() => expect(boldSwitch).toBeChecked());
    expect(mockedUseTemplateCatalog).toHaveBeenCalledTimes(1);
    const row = boldSwitch.closest(".resume-typography-row") as HTMLElement;
    expect(row).not.toBeNull();
    expect(within(row).getByText(t("typography.entryStyle.source.template"))).toBeInTheDocument();
    expect(within(row).getByLabelText(t("typography.row.source.template"))).toBeInTheDocument();
  });

  it("已有 catalog prop 的宿主不触发兜底取数，并直接使用传入目录（无 bold 默认 → 开关关）", () => {
    mockedUseTemplateCatalog.mockClear();
    renderPopover({
      template_role_defaults: {
        classic: { entry_title: { font_scale: 1.07 } },
      },
    } as unknown as ResumeTemplateCatalog);

    const boldSwitch = screen.getByRole("switch", { name: t("typography.prop.bold") });
    expect(boldSwitch).not.toBeChecked();
    expect(
      within(boldSwitch.closest(".resume-typography-row") as HTMLElement).getByText(
        t("typography.entryStyle.source.template"),
      ),
    ).toBeInTheDocument();
    expect(mockedUseTemplateCatalog).not.toHaveBeenCalled();
  });
});

/**
 * I-21：浮层里的 Escape 只能关浮层，不能连带关掉制作台弹窗。
 *
 * 浮层 portal 到 body，Esc 不再经过 `.document-editor` 的 A3 分层（那里会 stopPropagation
 * 拦住工作台弹窗），所以浮层自己在 `window` 的**捕获阶段**吃掉 Esc。这条测试用"挂在
 * window 冒泡阶段的制作台弹窗"做哨兵：捕获阶段 stopPropagation 之后，冒泡阶段的监听器
 * 必须一个都收不到。谁把 stopPropagation 删了，这里立刻红。
 */
describe("ChipStylePopover · Escape 分层（I-21）", () => {
  it("浮层里按 Esc → 浮层关闭，制作台弹窗仍开着", () => {
    const onClose = vi.fn();
    const closeWorkbench = vi.fn();
    render(
      <I18nProvider>
        <DocumentExpandContext.Provider
          value={{ expandedPath: null, toggleExpand: () => {}, setExpanded: () => {} }}
        >
          <ChipStylePopover
            state={STATE}
            document={makeDoc()}
            layout={makeLayout()}
            onClose={onClose}
            onLayoutChange={vi.fn()}
          />
        </DocumentExpandContext.Provider>
      </I18nProvider>,
    );
    // 制作台弹窗的 Esc：真实实现挂在 document / window 的冒泡阶段（antd Modal 同款）。
    const onWorkbenchKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeWorkbench();
    };
    window.addEventListener("keydown", onWorkbenchKey);
    try {
      // 从浮层内部按下（真实焦点落在浮层控件上）。
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    } finally {
      window.removeEventListener("keydown", onWorkbenchKey);
    }
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(closeWorkbench).not.toHaveBeenCalled();
  });
});
