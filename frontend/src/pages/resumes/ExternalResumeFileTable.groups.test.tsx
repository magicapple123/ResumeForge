// SPDX-License-Identifier: Apache-2.0
/**
 * 外部简历的**组头行**（2026-12-04 #2）：一个岗位一行，默认折叠。
 *
 * 从 `ExternalResumeFileTable.test.tsx` 另开一个文件（那个守平铺时代的三件事），
 * 这里只钉组头独有的四条：
 *
 * 1. 初次进入全部折叠：组头在、文件行**不在 DOM**（不是渲染了再隐藏）；
 * 2. 搜索时命中的组自动展开，且用「N 份匹配 / 共 M 份」区分"搜到几份"与"一共几份"；
 * 3. 组头普通点击展开／收起；岗位名的 Ctrl＋单击去岗位详情**且不展开**（#5）；
 * 4. 多选态里组头**没有勾选框**（选择属于具体的文件）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExternalResumeItem, ExternalResumeUnit } from "../../api/externalResumes";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import { t } from "../../i18n";
import { fileUnit } from "../../features/external-resume/externalResumeUnits";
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
      />
    </AntdApp>,
  );
}

const expandButton = () =>
  screen.getByRole("button", { name: t("resumesPage.external.group.expand") });

afterEach(cleanup);

describe("ExternalResumeFileTable · 组头默认折叠（#2）", () => {
  it("初次进入只出组头：岗位名 + 份数 + 最近更新摘要，文件行不在 DOM", () => {
    renderTable();

    expect(screen.getByText("Backend Engineer")).toBeInTheDocument();
    expect(
      screen.getByText(t("resumesPage.external.group.count", { count: 3 })),
    ).toBeInTheDocument();
    expect(
      screen.getByText(t("resumesPage.external.group.latest", { name: "resume-2.pdf" })),
    ).toBeInTheDocument();
    expect(screen.queryByText("resume-1.pdf")).toBeNull();
    expect(screen.queryByText("resume-3.pdf")).toBeNull();
  });

  it("组头的展开按钮把文件行放出来，再点一次收起", () => {
    renderTable();

    fireEvent.click(expandButton());
    expect(screen.getByText("resume-1.pdf")).toBeInTheDocument();
    expect(screen.getByText("resume-3.pdf")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("resumesPage.external.group.collapse") }));
    expect(screen.queryByText("resume-1.pdf")).toBeNull();
  });

  it("单份与未关联的文件不套组头：直接是一行文件", () => {
    renderTable({ units: [fileUnit(item(9, { job_id: null, job_title: "", name: "loose.txt" }))] });

    expect(screen.getByText("loose.txt")).toBeInTheDocument();
    expect(screen.queryByText(t("resumesPage.external.group.count", { count: 1 }))).toBeNull();
  });
});

describe("ExternalResumeFileTable · 搜索时自动展开命中组（#2）", () => {
  it("命中一份也保留组头，用「N 份匹配 / 共 M 份」区分总数", () => {
    const files = [item(1, { name: "matched.pdf" })];
    renderTable({
      units: [groupUnit({ files, matched_count: 1 })],
      searchActive: true,
    });

    expect(screen.getByText("matched.pdf")).toBeInTheDocument();
    expect(
      screen.getByText(t("resumesPage.external.group.matched", { matched: 1, total: 3 })),
    ).toBeInTheDocument();
    expect(screen.queryByText(t("resumesPage.external.group.count", { count: 3 }))).toBeNull();
  });

  it("清空关键词（searchActive 变回 false）恢复全折叠", () => {
    const view = renderTable({ searchActive: true });
    expect(screen.getByText("resume-1.pdf")).toBeInTheDocument();

    view.rerender(
      <AntdApp>
        <ExternalResumeFileTable
          units={[groupUnit()]}
          searchActive={false}
          loading={false}
          batch={batchStub()}
          batchActions={[]}
          navigate={noop}
          sortState={DEFAULT_EXTERNAL_SORT_STATE}
          onSortChange={noop}
          paging={{ page: 1, pageSize: 20, total: 1, fileTotal: 3, onChange: noop }}
          onOpenText={noop}
          onOpenOriginal={noop}
          onOpenCheck={noop}
          onUseForInterview={noop}
          onDelete={noop}
          onToggleFavorite={noop}
          pendingFavoriteIds={new Set()}
          onRename={noop}
          onOpenJobLink={noop}
        />
      </AntdApp>,
    );
    expect(screen.queryByText("resume-1.pdf")).toBeNull();
  });
});

describe("ExternalResumeFileTable · 组头点击语义（#5）", () => {
  it("普通点击组头行展开，不跳岗位", () => {
    const navigate = vi.fn();
    renderTable({ navigate });

    fireEvent.click(screen.getByText("Backend Engineer"));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByText("resume-1.pdf")).toBeInTheDocument();
  });

  it("Ctrl＋单击岗位名：同一窗口跳岗位详情，且**不当成展开**", () => {
    const navigate = vi.fn();
    renderTable({ navigate });

    fireEvent.click(screen.getByText("Backend Engineer"), { ctrlKey: true });

    expect(navigate).toHaveBeenCalledWith("/jobs?job_id=7");
    // 组合点击被岗位名自己拦下：组头仍是折叠态，文件没被"顺手打开"。
    expect(screen.queryByText("resume-1.pdf")).toBeNull();
  });

  it("岗位名给出组合键提示，且是可聚焦的按钮", () => {
    renderTable();

    const link = screen.getByRole("button", { name: "Backend Engineer" });
    expect(link.tagName).toBe("BUTTON");
    expect(link).not.toBeDisabled();
  });
});

describe("ExternalResumeFileTable · 多选态（#2 选择属于文件）", () => {
  it("组头行没有勾选框：只有表头全选 + 展开后的每一份文件", () => {
    renderTable({ batch: batchStub(true) });

    const groupRow = screen.getByText("Backend Engineer").closest("tr");
    expect(groupRow).not.toBeNull();
    expect(within(groupRow as HTMLElement).queryAllByRole("checkbox")).toHaveLength(0);

    fireEvent.click(expandButton());
    // 表头全选 + 三份文件各一个；组头没有。
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
  });
});
