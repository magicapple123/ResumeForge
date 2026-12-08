// SPDX-License-Identifier: Apache-2.0
/**
 * 折叠视图（按岗位分组）的守卫（2026-11-26）。
 *
 * 这张表此前**一个测试都没有**：新视图 + 无测试 = 整行右键与列头排序的回归都没有
 * 闸门能拦住。两类用例：
 *
 * ## 整行右键（问题 1 / R3 / R25）
 * 1. 多版本组行：出现菜单，且**不含**删除 / 批量选择（组级破坏性动作仍不进菜单）；
 * 2. 版本行：单条动作（含「预览」与「批量选择」，R3 后两者都有）；
 * 3. 单版本组行：与平铺行同一份清单，含「批量选择」与「在岗位广场打开」（R25）。
 *
 * ## 列头三态（问题 2）
 * 4. 默认态三列都**不带**箭头（默认排序不是用户的选择）；
 * 5. 点「投递」按组内投递次数重排，且展开的组仍带着自己的版本行；
 * 6. 排序**不穿透**版本层：组内版本顺序仍是时间倒序；
 * 7. 点第三次取消，回默认态（等价于「恢复默认排序」重新出现）。
 *
 * ## 列宽声明（窄档裁字的根因，2026-11-26 返工）
 * 8. 表格必须是**定宽布局**，且身份列是唯一"不写宽度"的列；44px 的展开列已去掉
 *    （R1 第五条，箭头挪进身份格），所以 colgroup 的第 1 列就是身份列。
 *    jsdom 没有排版能力，这条守的是**声明**：真机数字（940 下 834/834、
 *    操作列右缘 = 容器右缘）由实机验收负责，这里只保证根因不再被改回去。
 *
 * 列宽/栅格对齐那一组（版本行与父表 `colgroup` 逐列对上）已拆到
 * `ResumeGroupedTable.alignment.test.tsx`：测试文件同样计入 500 行预算。
 *
 * 断言一律走 `t()`，不写死中文文案；菜单项用 `within(菜单)` 定位——菜单里有带图标的
 * 项，`getByRole("menuitem", { name })` 的可读名会把图标的 aria-label 也算进去，
 * 用文本定位更贴近用户看到的东西。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { t } from "../../i18n";
import type { ResumeBrief } from "../../types";
import { DEFAULT_GROUP_SORT_STATE, sortGroups, type GroupSortState } from "../../utils/groupSort";
import { groupResumes } from "../../features/resume/list/resumeGroups";
import { useState } from "react";
import ResumeGroupedTable from "./ResumeGroupedTable";
import { fitColumns } from "../../features/tables/columnFit";
import { stubHostWidth } from "../../test/hostWidth";
import { GROUP_COLUMN_SPECS } from "./resumeGroupLayout";

function resume(overrides: Partial<ResumeBrief> & { id: number }): ResumeBrief {
  return {
    title: `resume ${overrides.id}`,
    job_id: null,
    job_title: "",
    company: "",
    source: "manual",
    favorite: false,
    note: "",
    model: "",
    enhancement_enabled: false,
    enhancement_level: "balanced",
    template: "classic",
    format_name: "",
    format_config: {},
    page_limit: 1,
    font_scale: "standard",
    created_at: "2026-11-01T08:00:00",
    updated_at: "2026-11-01T08:00:00",
    delivery_count: 0,
    ...overrides,
  };
}

/**
 * 一个 3 版本的岗位组（投递 1 次）+ 一个单版本岗位组（投递 5 次）。
 *
 * 两个组的投递次数刻意不同：点「投递」排序时行序必须真的变——只断言"点得动"是不够的。
 */
function stackedGroups() {
  return groupResumes([
    resume({
      id: 11,
      job_id: 7,
      job_title: "frontend",
      company: "acme",
      delivery_count: 1,
      updated_at: "2026-11-10T08:00:00",
    }),
    resume({
      id: 12,
      job_id: 7,
      job_title: "frontend",
      company: "acme",
      delivery_count: 1,
      updated_at: "2026-11-09T08:00:00",
    }),
    resume({
      id: 13,
      job_id: 7,
      job_title: "frontend",
      company: "acme",
      delivery_count: 1,
      updated_at: "2026-11-08T08:00:00",
    }),
    resume({
      id: 21,
      job_id: 9,
      job_title: "backend",
      company: "beta",
      delivery_count: 5,
      updated_at: "2026-11-01T08:00:00",
    }),
  ]);
}

const IDLE_BATCH: BatchSelection<number> = {
  selecting: false,
  selectedIds: new Set(),
  selectedCount: 0,
  isSelected: () => false,
  toggle: () => {},
  toggleAll: () => {},
  setSelected: () => {},
  selectPage: () => {},
  enterSelecting: () => {},
  exitSelecting: () => {},
};

const noop = () => undefined;

interface RenderOptions {
  expandedKeys?: string[];
  /** 打开组级排序回路（页面在 useResumesPageView 里做的正是这件事）。 */
  sortable?: boolean;
  onSortChange?: (next: GroupSortState) => void;
  /** 页面持有的 `useNavigate`（#5 的 Ctrl＋单击走它）。 */
  navigate?: (path: string) => void;
}

/** 受控外壳：页面把 `sortGroups(groups, state)` 的结果喂给表格，这里照做。 */
function Harness({ options }: { options: RenderOptions }) {
  const [sortState, setSortState] = useState<GroupSortState>(DEFAULT_GROUP_SORT_STATE);
  const [expandedKeys, setExpandedKeys] = useState<string[]>(options.expandedKeys ?? []);
  const groups = sortGroups(stackedGroups(), sortState);
  return (
    <AntdApp>
      <ResumeGroupedTable
        groups={groups}
        totalGroups={groups.length}
        resumeCount={4}
        loading={false}
        batch={IDLE_BATCH}
        pendingFavoriteIds={new Set()}
        page={1}
        setPage={noop}
        pageSize={10}
        setPageSize={noop}
        toggleFavorite={vi.fn()}
        remove={vi.fn()}
        setPreviewId={noop}
        setRenameTarget={noop}
        setRenameValue={noop}
        setNoteTarget={noop}
        setNoteValue={noop}
        setDiffBase={noop}
        setDiffAgainstId={noop}
        setDiffResult={noop}
        groupSortState={sortState}
        onGroupSortChange={(next) => {
          options.onSortChange?.(next);
          setSortState(next);
        }}
        navigate={options.navigate ?? noop}
        expandedKeys={expandedKeys}
        setExpandedKeys={setExpandedKeys}
      />
    </AntdApp>
  );
}

function renderTable(options: RenderOptions = {}) {
  return render(<Harness options={options} />);
}

function rowOf(container: HTMLElement, rowKey: string): HTMLElement {
  const row = container.querySelector<HTMLElement>(`tbody tr[data-row-key="${rowKey}"]`);
  if (!row) throw new Error(`row not found: ${rowKey}`);
  return row;
}

/** 当前页的组行 key（按渲染顺序）。 */
function rowKeys(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].map(
    (row) => row.getAttribute("data-row-key") ?? "",
  );
}

/** 右键打开菜单并返回最近一次弹出的菜单容器。 */
async function openRowMenu(target: HTMLElement): Promise<HTMLElement> {
  fireEvent.contextMenu(target);
  return waitFor(() => {
    const menus = document.querySelectorAll<HTMLElement>(".ant-dropdown");
    const menu = menus[menus.length - 1];
    if (!menu) throw new Error("context menu did not open");
    return menu;
  });
}

/** 点一次列头。 */
function clickHeader(container: HTMLElement, label: string): void {
  const header = [...container.querySelectorAll<HTMLElement>(".ant-table-thead th")].find((th) =>
    th.textContent?.includes(label),
  );
  if (!header) throw new Error(`header not found: ${label}`);
  fireEvent.click(header);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ResumeGroupedTable 多版本组行右键", () => {
  it("出现组级菜单：展开 / 批量选择 / 去岗位广场 / 复制；删除仍是组级禁区", async () => {
    const { container } = renderTable();
    const group = stackedGroups().find((item) => item.versionCount > 1);
    if (!group) throw new Error("fixture must contain a stacked group");

    const menu = await openRowMenu(rowOf(container, group.key));

    expect(
      within(menu).getByText(
        t("resumesPage.list.group.expandVersions", { count: group.versionCount }),
      ),
    ).toBeInTheDocument();
    expect(within(menu).getByText(t("resumesPage.list.group.openJob"))).toBeInTheDocument();
    expect(within(menu).getByText(t("resumes.copy.job"))).toBeInTheDocument();
    // L-10-C：多版本组行也给「批量选择」（勾整组）；删除仍是组级禁区。
    expect(within(menu).getByText(t("common.action.batchSelect"))).toBeInTheDocument();
    expect(within(menu).queryByText(t("common.action.delete"))).toBeNull();
  });
});

describe("ResumeGroupedTable 版本行右键", () => {
  it("展开后版本行有单条动作（含预览与批量选择）", async () => {
    const { container } = renderTable({ expandedKeys: ["job:7"] });
    const versionRow = container.querySelector<HTMLElement>(".resume-version-row");
    if (!versionRow) throw new Error("expanded group must render version rows");

    const menu = await openRowMenu(versionRow);

    expect(within(menu).getByText(t("resumes.list.preview"))).toBeInTheDocument();
    expect(within(menu).getByText(t("common.action.delete"))).toBeInTheDocument();
    // R3（2026-11-26）：版本行原先以"多版本组不可整组勾选"为由不给批量入口，
    // 该前提随三态整组方案失效——现在与单条行同一份清单。
    expect(within(menu).getByText(t("common.action.batchSelect"))).toBeInTheDocument();
  });
});

describe("ResumeGroupedTable 单版本组行右键", () => {
  it("与平铺行同一份清单：含批量选择、预览与「在岗位广场打开」", async () => {
    const { container } = renderTable();
    const single = stackedGroups().find((item) => item.versionCount === 1);
    if (!single) throw new Error("fixture must contain a single-version group");

    const menu = await openRowMenu(rowOf(container, single.key));

    expect(within(menu).getByText(t("common.action.batchSelect"))).toBeInTheDocument();
    expect(within(menu).getByText(t("resumes.list.preview"))).toBeInTheDocument();
    // 单版本组就是一份简历：删除可以出现（右键删除仍走菜单里的二次确认）。
    expect(within(menu).getByText(t("common.action.delete"))).toBeInTheDocument();
    // R25：岗位名不再是左键链接，跳转只走菜单——所以这一项**必须**在。
    expect(within(menu).getByText(t("resumesPage.list.group.openJob"))).toBeInTheDocument();
  });
});

describe("ResumeGroupedTable 岗位名 Ctrl＋单击（#5）", () => {
  it("普通点击不跳岗位也不展开组；Ctrl＋单击才在同窗口打开岗位详情", () => {
    const navigate = vi.fn();
    const { container } = renderTable({ navigate });
    const jobLink = within(rowOf(container, "job:7")).getByRole("button", { name: "frontend" });

    // 普通点击：留在列表（原来那种"点一下岗位名就被带走"的误触不再回来）。
    fireEvent.click(jobLink);
    expect(navigate).not.toHaveBeenCalled();
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(0);

    // 组合点击：一次导航到 `/jobs?job_id=7`，且**不**顺带展开组（stopPropagation）。
    fireEvent.click(jobLink, { ctrlKey: true });
    expect(navigate).toHaveBeenCalledWith("/jobs?job_id=7");
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(0);
  });
});

/** 在给定内容盒宽度下渲染（jsdom 量不到布局，宽度由 `stubHostWidth` 注入）。 */
function renderAtWidth(width: number) {
  const restore = stubHostWidth(".resume-group-table", width);
  try {
    return renderTable();
  } finally {
    // 宽度在挂载的首帧就读进 state，之后的重渲染不受影响。
    restore();
  }
}

describe("ResumeGroupedTable 列宽声明", () => {
  it("定宽布局：身份列不写宽度（独占剩余空间），其余列取自 fit.widths，且没有独立的展开列", () => {
    const WIDTH = 1400;
    const { container } = renderAtWidth(WIDTH);
    const table = container.querySelector<HTMLTableElement>(".ant-table-content table");
    if (!table) throw new Error("grouped table not rendered");

    /**
     * 根因守卫：`auto` 布局会把每一列撑到 min-content，而身份列里的岗位名是
     * `white-space: nowrap`（要省略号），min-content 就是整串岗位名的宽度。940 视口实测
     * 被撑到 653，四列合计 968 > 容器 834，「操作」列被裁到只剩半个「展」字。
     */
    expect(table.style.tableLayout).toBe("fixed");

    const widths = [...table.querySelectorAll<HTMLTableColElement>("colgroup col")].map(
      (col) => col.style.width,
    );
    const fit = fitColumns(GROUP_COLUMN_SPECS, WIDTH);
    // 宽容器（≥ Σideal）：全部列按 ideal，收列与压缩都不触发。
    expect(fit.overflow).toBe(false);
    expect(fit.visible.size).toBe(GROUP_COLUMN_SPECS.length);
    // R1 第五条：44px 的展开列已去掉（箭头挪进身份格）。
    // #17：收藏列排第一，身份列（不写宽度）第二、吃剩余空间。
    expect(widths).toEqual([
      `${fit.widths.favorite}px`,
      "",
      `${fit.widths.note}px`,
      `${fit.widths.updated}px`,
      `${fit.widths.delivery}px`,
      `${fit.widths.actions}px`,
    ]);
    // 身份列是唯一不写宽度的列：它的宽度来自 `layout.widths.identity` 的求解，而不是 colgroup。
    expect(fit.widths.identity).toBeGreaterThan(0);
  });

  it("900 视口的内容盒（≈642）：备注与投递被收掉，必显列与时间列仍在，且不横滚", () => {
    const WIDTH = 642;
    const { container } = renderAtWidth(WIDTH);
    const fit = fitColumns(GROUP_COLUMN_SPECS, WIDTH);

    expect(fit.overflow).toBe(false);
    expect(fit.visible.has("note")).toBe(false);
    expect(fit.visible.has("delivery")).toBe(false);
    expect(fit.visible.has("updated")).toBe(true);
    expect(fit.visible.has("actions")).toBe(true);

    const headers = [...container.querySelectorAll<HTMLTableCellElement>("thead th")].map((th) =>
      (th.textContent ?? "").trim(),
    );
    expect(headers).toHaveLength(fit.visible.size);
    expect(headers.some((text) => text.includes(t("resumes.list.column.delivery")))).toBe(false);
    expect(headers.some((text) => text.includes(t("resumes.list.column.note")))).toBe(false);
    // 表宽被压到容器宽：不是靠横滚把列推出去。
    expect(container.querySelector<HTMLElement>(".ant-table-content table")?.style.width).toBe(
      `${WIDTH}px`,
    );
  });

  it("表头第一格是「收藏」，排序入口整体右移一格", () => {
    const { container } = renderTable();
    const headers = [...container.querySelectorAll<HTMLTableCellElement>("thead th")];
    expect(headers[0]?.textContent).toContain(t("resumes.list.column.favorite"));
    expect(headers[1]?.textContent).toContain(t("resumesPage.list.column.titleJob"));
  });
});

describe("ResumeGroupedTable 列头三态排序", () => {
  it("默认态三列都不带排序箭头", () => {
    const { container } = renderTable();

    // 默认排序是接口缺省行为，不是用户的选择：给它加箭头会让表头永远高亮。
    expect(container.querySelectorAll("th.ant-table-column-sort")).toHaveLength(0);
  });

  it("点「投递」按组内投递次数重排，展开的组仍带着自己的版本行", () => {
    const onSortChange = vi.fn();
    const { container } = renderTable({ expandedKeys: ["job:7"], onSortChange });
    const before = rowKeys(container);
    // 默认（最近更新倒序）：刚更新过的 job:7 在前。
    expect(before[0]).toBe("job:7");

    clickHeader(container, t("resumes.list.column.delivery"));

    // 一次点击 = 该列的默认方向（投递默认降序）：5 次的单版本组排到前面。
    expect(onSortChange).toHaveBeenCalledWith({
      field: "delivery",
      order: "desc",
      explicit: true,
    });
    const after = rowKeys(container);
    expect(after).not.toEqual(before);
    expect(after[0]).toBe("job:9");
    // 展开状态不因排序丢失：组行下面仍然挂着版本行。
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(3);
  });

  it("点「岗位 / 简历」按**公司**排（#3）：升序 acme 在前，降序 beta 在前", () => {
    const onSortChange = vi.fn();
    const { container } = renderTable({ onSortChange });

    clickHeader(container, t("resumesPage.list.column.titleJob"));
    // 列标题没变，排序字段换成了公司（默认方向升序）。
    expect(onSortChange).toHaveBeenCalledWith({ field: "company", order: "asc", explicit: true });
    expect(rowKeys(container)[0]).toBe("job:7"); // acme

    clickHeader(container, t("resumesPage.list.column.titleJob"));
    expect(onSortChange).toHaveBeenLastCalledWith({
      field: "company",
      order: "desc",
      explicit: true,
    });
    expect(rowKeys(container)[0]).toBe("job:9"); // beta
  });

  it("排序不穿透版本层：组内仍是时间倒序（最新在上）", () => {
    const { container } = renderTable({ expandedKeys: ["job:7"] });

    clickHeader(container, t("resumes.list.column.delivery"));

    // 版本行的第一列写着版本号：最新（第 3 版）必须仍在最上面。
    const labels = [...container.querySelectorAll(".resume-version-index")].map(
      (node) => node.textContent,
    );
    expect(labels).toEqual([
      t("resumes.list.versionLabel", { index: 3 }),
      t("resumes.list.versionLabel", { index: 2 }),
      t("resumes.list.versionLabel", { index: 1 }),
    ]);
  });

  it("点第三次取消排序，回到默认态", () => {
    const onSortChange = vi.fn();
    const { container } = renderTable({ onSortChange });

    clickHeader(container, t("resumes.list.column.delivery"));
    expect(container.querySelectorAll("th.ant-table-column-sort")).toHaveLength(1);

    clickHeader(container, t("resumes.list.column.delivery"));
    expect(onSortChange).toHaveBeenLastCalledWith({
      field: "delivery",
      order: "asc",
      explicit: true,
    });

    clickHeader(container, t("resumes.list.column.delivery"));
    // 第三次 = 取消：回默认态，箭头消失（页面上「恢复默认排序」也随之不再渲染）。
    expect(onSortChange).toHaveBeenLastCalledWith(DEFAULT_GROUP_SORT_STATE);
    expect(container.querySelectorAll("th.ant-table-column-sort")).toHaveLength(0);
  });

  it("分页文案同时给出岗位数与简历数", () => {
    const { container } = renderTable();

    expect(
      container.textContent?.includes(t("resumesPage.list.totalGroups", { groups: 2, resumes: 4 })),
    ).toBe(true);
  });
});

/**
 * 版本行与组行逐列对齐的守卫见 `ResumeGroupedTable.alignment.test.tsx`。
 */
