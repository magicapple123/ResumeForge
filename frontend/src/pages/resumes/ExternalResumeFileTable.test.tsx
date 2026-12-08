// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历「文件行」表格的三个纯前端行为（T09 / R9-1、R9-2、R9-3）。
 *
 * 面板那一层（取数、URL、删除）在 `ExternalResumePanel.test.tsx`；这里只钉表格自己的三件事：
 *
 * 1. **文件名可点**（Q4-A）：恒打开「原件」页；想看文本走行菜单「查看文本」；
 * 2. **列头三态**：无序 → 升 → 降 → 回默认，方向序列必须与列的默认方向一致（时间列
 *    默认降序，否则第一次点击会被 antd 当成"取消排序"，用户看到的是"点了没反应"）；
 * 3. **分页**：分页器常驻（与内部简历列表同口径），显示「共 N 份」与每页条数；
 *    切条数与翻页都只上报一次，条数变化必须落在 `(1, 新条数)`。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeItem } from "../../api/externalResumes";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { t } from "../../i18n";
import ExternalResumeFileTable, {
  DEFAULT_EXTERNAL_SORT_STATE,
  parseExternalSort,
} from "./ExternalResumeFileTable";
import type { ExternalSortState } from "./ExternalResumeFileTable";
import { fileUnit } from "../../features/external-resume/externalResumeUnits";
import { buildPrimaryActions, buildRowMenu } from "./externalResumeRowActions";
import type { ExternalRowActionDeps } from "./externalResumeRowActions";
import { defaultDetailTab } from "./useExternalResumeDetail";
import { fitColumns } from "../../features/tables/columnFit";
import { stubHostWidth } from "../../test/hostWidth";
import { EXTERNAL_COLUMN_SPECS, EXTERNAL_TABLE_IDEAL_WIDTH } from "./externalResumeFileColumns";

function item(overrides: Partial<ExternalResumeItem> = {}): ExternalResumeItem {
  return {
    id: 1,
    file_id: 11,
    name: "external-a.txt",
    mime: "text/plain",
    text_chars: 120,
    has_text: true,
    job_id: null,
    job_title: "",
    favorite: false,
    favorited_at: null,
    note: "",
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    ...overrides,
  };
}

/** 非多选态的 `BatchSelection`：表格只读 `selecting` / `selectedIds` / `setSelected`。 */
function batchStub(selecting = false): BatchSelection<number> {
  return {
    selecting,
    selectedIds: new Set<number>(),
    selectedCount: 0,
    isSelected: () => false,
    toggle: vi.fn(),
    toggleAll: vi.fn(),
    setSelected: vi.fn(),
    selectPage: vi.fn(),
    enterSelecting: vi.fn(),
    exitSelecting: vi.fn(),
  };
}

const noop = () => undefined;

function renderTable(ui: ReactElement) {
  return render(<AntdApp>{ui}</AntdApp>);
}

/**
 * 一份带齐所有稳定回调的表格；每个用例只覆盖自己关心的那几个。
 *
 * `files` 会按"每份文件一条独立条目"包成 `units`（组头行为另有专门的组测试文件），
 * 这样平铺时代的断言（文件名可点、星标、排序、分页）继续守在同一个表上。
 */
function table({
  files = [item()],
  ...overrides
}: { files?: ExternalResumeItem[] } & Record<string, unknown> = {}) {
  return (
    <ExternalResumeFileTable
      units={files.map(fileUnit)}
      searchActive={false}
      loading={false}
      batch={batchStub()}
      batchActions={[]}
      navigate={noop}
      sortState={DEFAULT_EXTERNAL_SORT_STATE}
      onSortChange={noop}
      paging={{
        page: 1,
        pageSize: 20,
        total: files.length,
        fileTotal: files.length,
        onChange: noop,
      }}
      onOpenText={noop}
      onOpenOriginal={noop}
      onOpenCheck={noop}
      onUseForInterview={noop}
      onDelete={noop}
      onToggleFavorite={noop}
      pendingFavoriteIds={new Set()}
      onRename={noop}
      onOpenJobLink={noop}
      onEditNote={noop}
      {...overrides}
    />
  );
}

afterEach(cleanup);

describe("ExternalResumeFileTable · #21 行菜单「设置目标岗位」", () => {
  const baselineDeps = (overrides: Partial<ExternalRowActionDeps> = {}): ExternalRowActionDeps => ({
    onOpenText: noop,
    onOpenOriginal: noop,
    onOpenCheck: noop,
    onUseForInterview: noop,
    onDelete: noop,
    onToggleFavorite: noop,
    onRename: noop,
    onOpenJobLink: noop,
    onEditNote: noop,
    enterSelecting: noop,
    ...overrides,
  });

  it("菜单项回调 onOpenJobLink，不再落到原件预览", () => {
    const onOpenJobLink = vi.fn();
    const onOpenOriginal = vi.fn();
    const menu = buildRowMenu(item(), baselineDeps({ onOpenJobLink, onOpenOriginal }));
    const jobItem = menu.find((entry) => entry.key === "job");

    if (jobItem && "onClick" in jobItem) jobItem.onClick?.();

    expect(onOpenJobLink).toHaveBeenCalledTimes(1);
    expect(onOpenOriginal).not.toHaveBeenCalled();
  });

  it("defaultDetailTab（Q4-A）：恒回「原件」页，不再按文字层分流", () => {
    expect(defaultDetailTab({ has_text: true })).toBe("original");
    expect(defaultDetailTab({ has_text: false })).toBe("original");
  });

  it("主操作恒落原件页：有文字 / 扫描件都调 onOpenOriginal，文案为「查看」", () => {
    for (const scanned of [false, true]) {
      const onOpenOriginal = vi.fn();
      const onOpenText = vi.fn();
      const [action] = buildPrimaryActions(
        item({ has_text: !scanned }),
        baselineDeps({ onOpenOriginal, onOpenText }),
      );
      action.onClick?.();
      expect(action.label).toBe(t("resumesPage.external.open"));
      expect(onOpenOriginal).toHaveBeenCalledTimes(1);
      expect(onOpenText).not.toHaveBeenCalled();
    }
  });
});

describe("parseExternalSort · URL → 排序状态", () => {
  it("合法的一对值原样变成显式排序", () => {
    expect(parseExternalSort("name", "asc")).toEqual({
      field: "name",
      order: "asc",
      explicit: true,
    });
  });

  it("缺一个、或值不在白名单里，一律回落默认（不把脏参数发给后端）", () => {
    expect(parseExternalSort(null, "asc")).toEqual(DEFAULT_EXTERNAL_SORT_STATE);
    expect(parseExternalSort("name", null)).toEqual(DEFAULT_EXTERNAL_SORT_STATE);
    expect(parseExternalSort("drop table", "asc")).toEqual(DEFAULT_EXTERNAL_SORT_STATE);
    expect(parseExternalSort("name", "sideways")).toEqual(DEFAULT_EXTERNAL_SORT_STATE);
  });
});

describe("ExternalResumeFileTable · 文件名可点（Q4-A）", () => {
  it("有文字的文件名也点开「原件」页，不再自动落「文本」页", () => {
    const onOpenText = vi.fn();
    const onOpenOriginal = vi.fn();
    renderTable(table({ onOpenText, onOpenOriginal }));

    fireEvent.click(screen.getByRole("button", { name: "external-a.txt" }));

    expect(onOpenOriginal).toHaveBeenCalledTimes(1);
    expect(onOpenText).not.toHaveBeenCalled();
  });

  it("没有文字层的文件名点开「原件」页（文本页对扫描件是空白）", () => {
    const onOpenText = vi.fn();
    const onOpenOriginal = vi.fn();
    renderTable(
      table({
        files: [
          item({ has_text: false, text_chars: 0, name: "scan.pdf", mime: "application/pdf" }),
        ],
        onOpenText,
        onOpenOriginal,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "scan.pdf" }));

    expect(onOpenOriginal).toHaveBeenCalledTimes(1);
    expect(onOpenText).not.toHaveBeenCalled();
  });
});

describe("ExternalResumeFileTable · 列头三态（R9-3）", () => {
  const fileHeader = () =>
    screen.getByRole("columnheader", { name: new RegExp(t("resumesPage.external.column.file")) });

  /** 用受控状态重渲染，模拟面板把新排序写回 URL 再传下来。 */
  function renderWithSort(onSortChange: (next: ExternalSortState) => void) {
    const view = (state: ExternalSortState) => table({ sortState: state, onSortChange });
    const rendered = renderTable(view(DEFAULT_EXTERNAL_SORT_STATE));
    return (state: ExternalSortState) => rendered.rerender(<AntdApp>{view(state)}</AntdApp>);
  }

  it("无序 → 升序 → 降序 → 回默认", () => {
    const onSortChange = vi.fn();
    const setSort = renderWithSort(onSortChange);

    fireEvent.click(fileHeader());
    expect(onSortChange).toHaveBeenLastCalledWith({ field: "name", order: "asc", explicit: true });

    setSort({ field: "name", order: "asc", explicit: true });
    fireEvent.click(fileHeader());
    expect(onSortChange).toHaveBeenLastCalledWith({ field: "name", order: "desc", explicit: true });

    setSort({ field: "name", order: "desc", explicit: true });
    fireEvent.click(fileHeader());
    // 第三次取消排序：回落默认（后端缺省就是 `created_at desc`），URL 里不再带参数。
    expect(onSortChange).toHaveBeenLastCalledWith(DEFAULT_EXTERNAL_SORT_STATE);
  });

  it("时间列默认降序，所以第一次点击是降序而不是「取消」", () => {
    const onSortChange = vi.fn();
    renderTable(table({ onSortChange }));

    fireEvent.click(
      screen.getByRole("columnheader", {
        name: new RegExp(t("resumesPage.external.column.created")),
      }),
    );

    expect(onSortChange).toHaveBeenLastCalledWith({
      field: "created_at",
      order: "desc",
      explicit: true,
    });
  });
});

describe("ExternalResumeFileTable · 分页（R9 / 与内部简历对齐）", () => {
  /**
   * 常驻：**9 条也出现分页器**并写明「共 9 份」。旧实现是 `total > pageSize` 才渲染，
   * 几份简历时用户既看不到总数、也不知道列表是不是被截断过。
   */
  it("9 条数据也有分页器，并显示「共 9 份」", () => {
    const { container } = renderTable(
      table({ paging: { page: 1, pageSize: 20, total: 9, fileTotal: 9, onChange: noop } }),
    );

    const pagination = container.querySelector(".external-resume-pagination");
    expect(pagination).not.toBeNull();
    expect(
      within(pagination as HTMLElement).getByText(t("resumesPage.external.total", { count: 9 })),
    ).toBeInTheDocument();
  });

  /**
   * 每页条数可选（10 / 20 / 50）：切条数**只上报一次**，第二个参数是新条数。
   *
   * 分页器不负责回第 1 页（它只会给出"当前页 + 新条数"），回第 1 页是面板按
   * `nextSize !== pageSize` 分流后调 `setPageSize` 的事——面板用例里钉那条。
   */
  it("每页条数可选：切 10 只上报一次", async () => {
    const onChange = vi.fn();
    // 总数 9（不到 antd「超过 50 条才默认给条数选择器」的阈值）：这一段必须靠
    // `showSizeChanger` 显式打开，去掉它这条会红。
    const { container } = renderTable(
      table({ paging: { page: 1, pageSize: 20, total: 9, fileTotal: 9, onChange } }),
    );

    // 条数选择器是 `showSizeChanger` 才有的那一段（去掉它这条会红）。
    const selector = container.querySelector(".ant-pagination-options .ant-select");
    expect(selector).not.toBeNull();
    fireEvent.mouseDown(selector as Element);
    // 选项文案随语言变（「10 条/页」/「10 / page」），按值匹配。
    fireEvent.click(await screen.findByRole("option", { name: /^10\b/ }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0].slice(0, 2)).toEqual([1, 10]);
  });

  it("翻页把页码与当前条数一起回传给面板", () => {
    const onChange = vi.fn();
    const { container } = renderTable(
      table({ paging: { page: 1, pageSize: 20, total: 120, fileTotal: 120, onChange } }),
    );

    expect(container.querySelector(".ant-pagination")).not.toBeNull();
    fireEvent.click(within(screen.getByTitle("2")).getByText("2"));

    // antd 的 `onChange` 带两个参数（页码 + 每页条数）；条数没变，面板按翻页处理。
    expect(onChange.mock.calls[0]).toEqual([2, 20]);
  });
});

describe("ExternalResumeFileTable · 收藏与备注（T28）", () => {
  /** 星标：`aria-label` 随状态变（收藏 / 取消收藏），点它就上报"切换"。 */
  const star = (label: string) => screen.getByRole("button", { name: label });

  it("点星标上报「切换收藏」，写作与刷新留在面板", () => {
    const onToggleFavorite = vi.fn();
    const { container } = renderTable(table({ onToggleFavorite }));

    fireEvent.click(star(t("resumes.list.favoriteAdd")));

    expect(onToggleFavorite).toHaveBeenCalledTimes(1);
    expect(onToggleFavorite.mock.calls[0][0].id).toBe(1);
    // #17：收藏列是第一列——表头第一格是「收藏」，星标落在该行第 1 个 td。
    const headers = [...container.querySelectorAll<HTMLTableCellElement>("thead th")];
    expect(headers[0]?.textContent).toContain(t("resumes.list.column.favorite"));
    const button = screen.getByRole("button", { name: t("resumes.list.favoriteAdd") });
    const cell = button.closest("td");
    const dataRow = container.querySelector(".ant-table-tbody tr.ant-table-row");
    expect(cell).toBe(dataRow?.querySelector("td:first-child"));
  });

  it("已收藏的行：星标的无障碍名是「取消收藏」，且 aria-pressed 为真", () => {
    renderTable(table({ files: [item({ favorite: true })] }));

    const button = star(t("resumes.list.favoriteRemove"));
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("备注列存在：行内展示自己的备注，文件格不再内联同一份备注", () => {
    const { container, rerender } = renderTable(
      table({
        files: [item({ id: 1, note: "client-version" }), item({ id: 2, name: "b.pdf", note: "" })],
      }),
    );

    const headers = [...container.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(headers.some((text) => text?.includes(t("resumesPage.external.column.note")))).toBe(
      true,
    );

    const noteCells = [...container.querySelectorAll(".external-resume-note-cell")];
    expect(noteCells.map((cell) => cell.textContent)).toEqual(["client-version"]);

    // 同一份备注不再出现在文件格里（列是唯一展示）。
    expect(container.querySelector(".external-resume-note")).toBeNull();

    rerender(<AntdApp>{table({ files: [item({ note: "" })] })}</AntdApp>);
    expect(container.querySelector(".external-resume-note-cell")).toBeNull();
  });

  it("备注列让表格宽增加 180（七列 1156）", () => {
    const { container } = renderTable(table());
    const tableEl = container.querySelector<HTMLTableElement>(".ant-table-content table");
    if (!tableEl) throw new Error("external table not rendered");
    expect(tableEl.style.width).toBe("1156px");
    const widths = [...tableEl.querySelectorAll<HTMLTableColElement>("colgroup col")].map(
      (col) => col.style.width,
    );
    expect(widths).toEqual(["48px", "260px", "232px", "180px", "128px", "128px", "180px"]);
  });

  /**
   * 条目 7：判据是**容器宽**。1092 视口（侧栏展开）的内容盒约 834——旧实现用
   * `mqMax("narrow")` 按视口隐藏「最近更新」，侧栏一折叠就判错；现在按列宽算档：
   * 先收 priority 2（最近更新、备注、收藏），上传时间（priority 1）留下。
   */
  it("1092 视口的内容盒（834）：收掉「最近更新」，不靠横滚把列推出去", () => {
    const WIDTH = 834;
    const restore = stubHostWidth(".external-resume-files-wrapper", WIDTH);
    let container: HTMLElement;
    try {
      container = renderTable(table()).container;
    } finally {
      restore();
    }
    const fit = fitColumns(EXTERNAL_COLUMN_SPECS, WIDTH);

    expect(fit.overflow).toBe(false);
    expect(fit.visible.has("updated")).toBe(false);
    expect(fit.visible.has("note")).toBe(false);
    // 上传时间（priority 1）比「最近更新」（priority 2）更晚被收。
    expect(fit.visible.has("created")).toBe(true);
    expect(fit.visible.has("file")).toBe(true);
    expect(fit.visible.has("actions")).toBe(true);

    const tableEl = container.querySelector<HTMLTableElement>(".ant-table-content table");
    if (!tableEl) throw new Error("external table not rendered");
    // 表宽 == 容器宽：不是靠横向滚动把收不下的列推到屏幕外。
    expect(tableEl.style.width).toBe(`${WIDTH}px`);
    expect(
      screen.queryByRole("columnheader", {
        name: new RegExp(t("resumesPage.external.column.updated")),
      }),
    ).toBeNull();
    expect(
      screen.getByRole("columnheader", {
        name: new RegExp(t("resumesPage.external.column.created")),
      }),
    ).toBeInTheDocument();
  });

  it("容器够宽（≥ Σideal）：七列全显，表宽等于列宽和，与兜底常量同源", () => {
    const fit = fitColumns(EXTERNAL_COLUMN_SPECS, EXTERNAL_TABLE_IDEAL_WIDTH);

    expect(fit.visible.size).toBe(EXTERNAL_COLUMN_SPECS.length);
    expect(fit.overflow).toBe(false);
    expect(fit.tableWidth).toBe(EXTERNAL_TABLE_IDEAL_WIDTH);
  });

  it("「最近更新」列默认降序：第一次点击就是降序（不是「取消排序」）", () => {
    const onSortChange = vi.fn();
    renderTable(table({ onSortChange }));

    fireEvent.click(
      screen.getByRole("columnheader", {
        name: new RegExp(t("resumesPage.external.column.updated")),
      }),
    );

    expect(onSortChange).toHaveBeenLastCalledWith({
      field: "updated_at",
      order: "desc",
      explicit: true,
    });
  });
});
