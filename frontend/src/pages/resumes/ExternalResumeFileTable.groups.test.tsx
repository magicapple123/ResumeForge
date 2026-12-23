// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历的**组头行**（2026-12-04 #2 组头重做 / 子项层级 / 换行 = 002 + 003 + 006）。
 *
 * 从 `ExternalResumeFileTable.test.tsx` 另开一个文件（那个守平铺时代的三件事），
 * 这里只钉组头与新层级独有的东西：
 *
 * 1. **组头把「文件 + 目标岗位」并成一格**（2026-12-04 方案 A）：标题 + 份数徽标同格，
 *    六列信息一个不少，也没有一个 `—`；
 * 2. 收藏列是只读**聚合星标**（三态，`role="img"`），份数徽标把最新文件名挂在 `title` 上，
 *    上传时间给组内**最早**、最近更新给组内最新；
 * 3. 操作列是「展开 / 收起」文字按钮（不带份数），点到它只切换一次；
 * 4. 展开后子项缩进 + 竖线（类名挂在文件格内部的包裹层）、组内最后一行带 `is-last`；
 * 5. 子项**不重复岗位信息**（文件列跨两列，岗位格让位）；
 * 6. 多选态：组头仍没有勾选框，子项的缩进类名不因多挂一列而错位。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeItem, ExternalResumeUnit } from "../../api/externalResumes";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { t } from "../../i18n";
import { fileUnit } from "../../features/external-resume/externalResumeUnits";
import { formatDateTime } from "../../utils/format";
import ExternalResumeFileTable, { DEFAULT_EXTERNAL_SORT_STATE } from "./ExternalResumeFileTable";

function item(id: number, overrides: Partial<ExternalResumeItem> = {}): ExternalResumeItem {
  return {
    id,
    file_id: id + 10,
    name: `resume-${id}.pdf`,
    mime: "application/pdf",
    text_chars: 120,
    has_text: true,
    job_id: 7,
    job_title: "Backend Engineer",
    favorite: false,
    created_at: "2026-11-10T10:00:00",
    updated_at: "2026-11-10T10:00:00",
    warnings: [],
    ...overrides,
  };
}

function groupUnit(overrides: Partial<ExternalResumeUnit> = {}): ExternalResumeUnit {
  const files = [item(1), item(2), item(3)];
  return {
    key: "group:7",
    kind: "group",
    job_id: 7,
    job_title: "Backend Engineer",
    total_count: 3,
    matched_count: 3,
    latest_name: "resume-2.pdf",
    latest_updated_at: "2026-12-03T10:00:00",
    favorite_count: 1,
    earliest_created_at: "2026-11-01T09:00:00",
    files,
    ...overrides,
  };
}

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

function renderTable({
  units = [groupUnit()],
  searchActive = false,
  batch = batchStub(),
  navigate = noop as (path: string) => void,
}: {
  units?: ExternalResumeUnit[];
  searchActive?: boolean;
  batch?: BatchSelection<number>;
  navigate?: (path: string) => void;
} = {}) {
  const files = units.flatMap((unit) => unit.files);
  return render(
    <AntdApp>
      <ExternalResumeFileTable
        units={units}
        searchActive={searchActive}
        loading={false}
        batch={batch}
        batchActions={[]}
        navigate={navigate}
        sortState={DEFAULT_EXTERNAL_SORT_STATE}
        onSortChange={noop}
        paging={{
          page: 1,
          pageSize: 20,
          total: units.length,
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
      />
    </AntdApp>,
  );
}

/** 组头行：岗位名所在的那一行。 */
const groupRow = () => screen.getByText("Backend Engineer").closest("tr") as HTMLElement;
/** 操作列的展开按钮：无障碍名是完整句子（可见文字只有「展开」）。 */
const expandButton = () =>
  screen.getByRole("button", { name: t("resumesPage.external.group.expand") });
const collapseButton = () =>
  screen.getByRole("button", { name: t("resumesPage.external.group.collapse") });

/**
 * 组内子行**常驻 DOM**（条目 4）：展开与否不再是"有没有这一行"，而是行上的
 * `is-open` / `is-closed`。所以"收起态"要按类名断言，不能再写 `queryByText(...)` 判空。
 */
const childRows = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLTableRowElement>("tr.external-resume-child-row"),
];
const openChildRows = (container: HTMLElement) =>
  childRows(container).filter((row) => row.classList.contains("is-open"));
const closedChildRows = (container: HTMLElement) =>
  childRows(container).filter((row) => row.classList.contains("is-closed"));

afterEach(cleanup);

describe("ExternalResumeFileTable · 组头信息完整（002 / 方案 A）", () => {
  it("收藏聚合星标 + 份数 + 岗位名 + 上传时间 + 最近更新 + 展开按钮，没有一个空列", () => {
    const { container } = renderTable();

    // 收藏列：只读聚合星标（三态），aria-label 用外部简历自己的句子。
    const badge = container.querySelector(".rf-group-favorite-badge") as HTMLElement;
    expect(badge).not.toBeNull();
    expect(badge.getAttribute("role")).toBe("img");
    expect(badge.getAttribute("aria-label")).toBe(
      t("resumesPage.external.group.favoriteBadge.partial", { count: 1, total: 3 }),
    );

    // 文件列：份数（次要文字），title 挂组头摘要文件名（= 按文件名排序时的排序键）。
    const count = container.querySelector(".external-resume-group-count") as HTMLElement;
    expect(count.textContent).toBe(t("resumesPage.external.group.count", { count: 3 }));
    expect(count.getAttribute("title")).toBe("resume-2.pdf");

    // 目标岗位列：岗位名 + 装饰三角（aria-hidden，不进无障碍树）。
    expect(screen.getByRole("button", { name: "Backend Engineer" })).toBeInTheDocument();
    expect(container.querySelector(".external-resume-group-caret")).not.toBeNull();

    // 两列时间：上传时间 = 组内**最早**，最近更新 = 组内最新，不能同值。
    expect(screen.getByText(formatDateTime("2026-11-01T09:00:00"))).toBeInTheDocument();
    expect(screen.getByText(formatDateTime("2026-12-03T10:00:00"))).toBeInTheDocument();

    // 操作列：「展开」（文字按钮，不带份数）。
    expect(expandButton().textContent).toBe(t("resumesPage.external.group.expandLabel"));
    // 备注列（Q9）是唯一允许为空的列：空备注给破折号，不渲染备注文本节点。
    expect(groupRow().querySelector(".external-resume-note-cell")).toBeNull();
    expect(within(groupRow()).getByText("—")).toBeInTheDocument();
  });

  /**
   * 2026-12-04 方案 A：组头把「文件 + 目标岗位」并成一格。
   *
   * 原因：文件列 260px 里只有「2 份简历」约 60px，右侧空 200px，岗位名被推到第三列，
   * 整行断成两截。合并后标题从左边连续读，份数变成跟在标题后的徽标；六列信息一个不少
   * （收藏 / 合并格 / 上传时间 / 最近更新 / 操作），只是少了中间那块空白。
   */
  it("组头把「文件 + 目标岗位」两列并成一格：6 个单元格、合并格同时含标题与份数", () => {
    renderTable();

    const cells = [...groupRow().querySelectorAll<HTMLTableCellElement>("td")];
    // 岗位列 `colSpan: 0` 让位后 antd 不再渲染那一格；备注列（Q9）排在岗位之后。
    expect(cells.map((cell) => cell.colSpan)).toEqual([1, 2, 1, 1, 1, 1]);
    const merged = cells[1];
    expect(merged.textContent).toContain("Backend Engineer");
    expect(merged.textContent).toContain(t("resumesPage.external.group.count", { count: 3 }));
  });

  it("备注列：组头给组内最新文件，展开后每行给各自的备注", () => {
    const { container } = renderTable({
      units: [
        groupUnit({
          files: [item(1, { note: "group-latest" }), item(2, { note: "second-version" })],
          total_count: 2,
          matched_count: 2,
        }),
      ],
    });

    expect(groupRow().querySelector(".external-resume-note-cell")?.textContent).toBe(
      "group-latest",
    );

    fireEvent.click(expandButton());
    // 子行常驻，备注格在收起态也在 DOM 里；这里只数**展开行**里的，才说明"展开后每行给
    // 各自的备注"。
    const notesIn = (row: HTMLElement) =>
      [...row.querySelectorAll(".external-resume-note-cell")].map((cell) => cell.textContent);
    expect(openChildRows(container).map((row) => notesIn(row))).toEqual([
      ["group-latest"],
      ["second-version"],
    ]);
  });

  it("三态星标：0 份收藏是空心星，全部收藏是实心星全色", () => {
    const none = renderTable({ units: [groupUnit({ favorite_count: 0 })] });
    expect(
      none.container.querySelector(".rf-group-favorite-badge")?.getAttribute("aria-label"),
    ).toBe(t("resumesPage.external.group.favoriteBadge.none", { total: 3 }));
    expect(none.container.querySelector(".rf-group-favorite-badge--none")).not.toBeNull();
    none.unmount();

    const all = renderTable({ units: [groupUnit({ favorite_count: 3 })] });
    expect(
      all.container.querySelector(".rf-group-favorite-badge")?.getAttribute("aria-label"),
    ).toBe(t("resumesPage.external.group.favoriteBadge.all", { count: 3, total: 3 }));
    expect(all.container.querySelector(".rf-group-favorite-badge--partial")).toBeNull();
  });

  it("老响应没有 favorite_count / earliest_created_at：退化成 0 与空时间，不炸整表", () => {
    const legacy = groupUnit();
    delete (legacy as { favorite_count?: number }).favorite_count;
    delete (legacy as { earliest_created_at?: string | null }).earliest_created_at;
    const { container } = renderTable({ units: [legacy] });

    expect(container.querySelector(".rf-group-favorite-badge")?.getAttribute("aria-label")).toBe(
      t("resumesPage.external.group.favoriteBadge.none", { total: 3 }),
    );
    // 时间缺失时沿用既有的占位写法（`-`），不是崩溃或 `Invalid Date`。
    expect(within(groupRow()).queryByText(/Invalid/)).toBeNull();
  });
});

describe("ExternalResumeFileTable · 展开 / 收起（002）", () => {
  it("点击操作列按钮：子行从收起变展开，文案变「收起」，再点一次收起", () => {
    const { container } = renderTable();
    // 条目 4：子行常驻，折叠只是"收着"——DOM 里一直有 3 行。
    expect(childRows(container)).toHaveLength(3);
    expect(closedChildRows(container)).toHaveLength(3);

    fireEvent.click(expandButton());
    expect(openChildRows(container)).toHaveLength(3);
    expect(closedChildRows(container)).toHaveLength(0);
    expect(collapseButton().textContent).toBe(t("resumesPage.external.group.collapseLabel"));

    fireEvent.click(collapseButton());
    expect(closedChildRows(container)).toHaveLength(3);
    expect(openChildRows(container)).toHaveLength(0);
  });

  it("点按钮只切换一次（stopPropagation）：不会先展开又被行点击收回", () => {
    const { container } = renderTable();

    fireEvent.click(expandButton());

    expect(expandButton).not.toBeNull();
    expect(openChildRows(container)).toHaveLength(3);
    expect(collapseButton().getAttribute("aria-expanded")).toBe("true");
  });

  it("普通点击组头行也展开，且不跳岗位", () => {
    const navigate = vi.fn();
    const { container } = renderTable({ navigate });

    fireEvent.click(screen.getByText("Backend Engineer"));

    expect(navigate).not.toHaveBeenCalled();
    expect(openChildRows(container)).toHaveLength(3);
  });

  it("Ctrl＋单击岗位名：同一窗口跳岗位详情，且**不当成展开**", () => {
    const navigate = vi.fn();
    const { container } = renderTable({ navigate });

    fireEvent.click(screen.getByText("Backend Engineer"), { ctrlKey: true });

    expect(navigate).toHaveBeenCalledWith("/jobs?job_id=7");
    expect(closedChildRows(container)).toHaveLength(3);
  });
});

describe("ExternalResumeFileTable · 子项层级（003）", () => {
  it("展开后子项挂在文件格内部的包裹层上：is-child + 最后一行 is-last", () => {
    const { container } = renderTable();
    fireEvent.click(expandButton());

    // 缩进与竖线都在这三个 `.external-resume-file.is-child` 上（不是 td:nth-child）。
    expect(container.querySelectorAll(".external-resume-file.is-child")).toHaveLength(3);
    // 组内最后一行由 buildUnitRows 给出 isLast，与 rows 的数量无关。
    expect(container.querySelectorAll("tr.external-resume-child-row.is-open")).toHaveLength(3);
    expect(container.querySelectorAll(".external-resume-child-row.is-last")).toHaveLength(1);
  });

  it("组内文件行只有六格：文件列跨两列，岗位格让位（不重复岗位信息）", () => {
    const { container } = renderTable();
    fireEvent.click(expandButton());

    // `resume-1.pdf` 在收起态也在 DOM 里（子行常驻），所以只在**展开行**里找它。
    const childRow = openChildRows(container).find((row) =>
      within(row).queryByText("resume-1.pdf"),
    ) as HTMLElement;
    const cells = [...childRow.querySelectorAll<HTMLTableCellElement>("td")];
    // 收藏 / 文件(colSpan 2) / 备注 / 上传时间 / 最近更新 / 操作 —— 岗位格 colSpan 0 不产生节点。
    expect(cells).toHaveLength(6);
    expect(cells[1].colSpan).toBe(2);
    // 子项里只有一份岗位名（组头那一个），文件行不再重复。
    expect(within(childRow).queryByText("Backend Engineer")).toBeNull();
  });

  it("独立文件行保持原样：不缩进，岗位列照常显示", () => {
    const { container } = renderTable({
      units: [fileUnit(item(9, { job_id: 5, job_title: "Data Engineer", name: "loose.txt" }))],
    });

    expect(container.querySelector(".external-resume-file.is-child")).toBeNull();
    expect(container.querySelector(".external-resume-child-row")).toBeNull();
    expect(screen.getByRole("button", { name: "Data Engineer" })).toBeInTheDocument();
  });

  it("多选态不错位：组头没有勾选框，子项仍是 is-child，勾选列只加在最前面", () => {
    const { container } = renderTable({ batch: batchStub(true) });

    expect(within(groupRow()).queryAllByRole("checkbox")).toHaveLength(0);
    // 收起行里也有勾选框（常驻 DOM）：行本身 inert + `pointer-events: none`，点不到。
    expect(childRows(container)).toHaveLength(3);
    expect(closedChildRows(container)).toHaveLength(3);

    fireEvent.click(expandButton());
    // 表头全选 + 三份文件各一个；组头没有。
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
    expect(openChildRows(container)).toHaveLength(3);
    expect(container.querySelectorAll(".external-resume-file.is-child")).toHaveLength(3);

    const childRow = openChildRows(container)[0];
    const cells = [...childRow.querySelectorAll<HTMLTableCellElement>("td")];
    // 勾选 + 收藏 + 文件(colSpan 2) + 备注 + 两列时间 + 操作 = 七格，缩进类名不受影响。
    expect(cells).toHaveLength(7);
    expect(cells[2].colSpan).toBe(2);
  });
});

describe("ExternalResumeFileTable · 换行与名称区分（006）", () => {
  it("长文件名不截断：控件保留完整文本并挂 title，长文本能落到多行", () => {
    const longName = "黄岑果-阿里云-AI产品经理-VibeCoding方向-20261124最终版";
    renderTable({ units: [fileUnit(item(4, { name: longName, job_id: null, job_title: "" }))] });

    const name = screen.getByRole("button", { name: longName });
    expect(name).toHaveAttribute("title", longName);
    expect(name.textContent).toBe(longName);
  });

  it("岗位名是深色纯文本，不是蓝色 Tag；组头与文件行共用 jobCell", () => {
    const { container } = renderTable({
      units: [fileUnit(item(9, { job_id: 5, job_title: "Data Engineer", name: "loose.txt" }))],
    });

    // 旧的蓝色标签整体消失。
    expect(container.querySelector(".external-resume-job")).toBeNull();
    const link = screen.getByRole("button", { name: "Data Engineer" });
    expect(link.className).toContain("external-resume-job-name");
  });

  it("岗位格显示「岗位名 · 公司」；无公司不渲染分隔符", () => {
    const { container } = renderTable({
      units: [
        fileUnit(
          item(9, {
            job_id: 5,
            job_title: "Data Engineer",
            job_company: "ByteDance",
            name: "with-company.txt",
          }),
        ),
        fileUnit(
          item(10, { job_id: 6, job_title: "PM", job_company: "", name: "no-company.txt" }),
        ),
      ],
    });

    const withCompany = container.querySelector(".external-resume-job-name");
    expect(withCompany).toHaveTextContent("Data Engineer · ByteDance");
    expect(withCompany?.querySelector(".external-resume-job-company")).toHaveTextContent(
      "ByteDance",
    );
    const noCompany = container.querySelectorAll(".external-resume-job-name")[1];
    expect(noCompany).toHaveTextContent("PM");
    expect(noCompany.querySelector(".external-resume-job-company")).toBeNull();
  });
});

describe("ExternalResumeFileTable · 搜索态与默认折叠", () => {
  it("初次进入全部收起：子行在 DOM 里但 inert、不可聚焦", () => {
    const { container } = renderTable();
    expect(expandButton()).toBeInTheDocument();
    // 条目 4：子行常驻，收起态靠 `is-closed` + `inert`（Tab 与无障碍树都进不去）。
    const rows = childRows(container);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.classList.contains("is-closed"))).toBe(true);
    expect(rows.every((row) => row.hasAttribute("inert"))).toBe(true);
  });

  it("搜索命中一份也保留组头，用「N 份匹配 / 共 M 份」区分总数", () => {
    const { container } = renderTable({
      units: [groupUnit({ files: [item(1, { name: "matched.pdf" })], matched_count: 1 })],
      searchActive: true,
    });

    // 命中的组自动展开：这一行是 `is-open`，所以文案真的露得出来。
    const [row] = openChildRows(container);
    expect(row).toBeDefined();
    expect(within(row).getByText("matched.pdf")).toBeInTheDocument();
    expect(
      screen.getByText(t("resumesPage.external.group.matched", { matched: 1, total: 3 })),
    ).toBeInTheDocument();
    expect(screen.queryByText(t("resumesPage.external.group.count", { count: 3 }))).toBeNull();
  });
});
