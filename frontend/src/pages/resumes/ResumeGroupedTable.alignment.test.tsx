// SPDX-License-Identifier: Apache-2.0
/**
 * 折叠视图「版本行与组行逐列对齐」（#2 剩下的 32px，2026-11-26）。
 *
 * 从 `ResumeGroupedTable.test.tsx` 拆出（文件行数预算 500，测试文件也计入）：本组用例
 * 有自己的栅格/样式桩，和右键菜单、列头三态那几组共用不上一份夹具。
 *
 * 1. 版本行栅格的**跟踪列**必须与父表 `colgroup` 逐列对上（首格 = 收藏列，第二格 =
 *    身份列，尾随三列同宽同序），窄档投递列在两边一起消失；
 * 2. 两套排布的水平内边距必须引用**同一个** `--rf-group-cell-pad-x`（读 CSS 文本断言）。
 *
 * jsdom 量不到像素，所以这里守的是"能用的宽度"这件事：列宽同源、内边距同源、间距不存在
 * ——三者一起成立，尾随列才可能落在同一条竖线上。CSS 侧的 token 归
 * `resumeVersionRowAlign.test.ts`。
 */
import { App as AntdApp } from "antd";
import { cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import type { ResumeBrief } from "../../types";
import { DEFAULT_GROUP_SORT_STATE, sortGroups } from "../../utils/groupSort";
import { groupResumes } from "../../features/resume/list/resumeGroups";
import ResumeGroupedTable from "./ResumeGroupedTable";
import { GROUP_COLUMN_WIDTHS } from "./resumeGroupLayout";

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

/** 一个 3 版本的岗位组 + 一个单版本岗位组：前者用来展开版本行，后者占住第二行。 */
function stackedGroups() {
  return groupResumes([
    resume({
      id: 11,
      job_id: 7,
      job_title: "frontend",
      company: "acme",
      delivery_count: 1,
      updated_at: "2026-11-10T08:00:00",
      note: "follow-up",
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

/** 只需要"展开某一组"：排序固定默认态，避免把列头三态那套行序断言带进来。 */
function Harness({ expandedKeys = [] }: { expandedKeys?: string[] }) {
  const [keys, setKeys] = useState<string[]>(expandedKeys);
  const groups = sortGroups(stackedGroups(), DEFAULT_GROUP_SORT_STATE);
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
        groupSortState={DEFAULT_GROUP_SORT_STATE}
        onGroupSortChange={noop}
        navigate={noop}
        expandedKeys={keys}
        setExpandedKeys={setKeys}
      />
    </AntdApp>
  );
}

function renderTable(options: { expandedKeys?: string[] } = {}) {
  return render(<Harness expandedKeys={options.expandedKeys} />);
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/**
 * jsdom 的 `matchMedia` 桩恒返回 `matches: false`（`src/test/setup.ts`），也就是"宽档"。
 * 窄档要单独打开：只让 `max-width` 查询命中，其它（颜色偏好等）维持 false。
 */
function stubNarrow(): () => void {
  const original = window.matchMedia;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
  return () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
  };
}

/** 宽档 + 内容区 ≥1366：只让 `min-width` 查询命中，备注列（Q9）因此下发。 */
function stubNoteWide(): () => void {
  const original = window.matchMedia;
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("min-width"),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
  return () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
  };
}

/** 按**顶层**空格切分 `grid-template-columns`（`minmax(0,1fr)` 括号里的空格不算分隔）。 */
function splitTracks(template: string): string[] {
  const tracks: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of template) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === " " && depth === 0) {
      if (current) tracks.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current) tracks.push(current);
  // jsdom 会把 `minmax(0,1fr)` 序列化成 `minmax(0px, 1fr)`：比之前先去空白。
  return tracks.map((track) => track.replace(/\s+/g, ""));
}

/** 版本行栅格的跟踪列 vs 父表 `colgroup`：这条是 32px 偏差的直接守卫。 */
function expectVersionTracksMatchTable(container: HTMLElement): void {
  const table = container.querySelector<HTMLTableElement>(".ant-table-content table");
  if (!table) throw new Error("grouped table not rendered");
  const columnWidths = [...table.querySelectorAll<HTMLTableColElement>("colgroup col")].map(
    (col) => col.style.width,
  );
  const versionRow = container.querySelector<HTMLElement>(".resume-version-row");
  if (!versionRow) throw new Error("expanded group must render version rows");
  const tracks = splitTracks(versionRow.style.gridTemplateColumns || "");

  // #17 之后父表第一列是收藏（48px），第二列才是身份列（不写宽度、吃剩余空间），
  // 版本行的前两个跟踪列与它们一一对应。
  expect(tracks[0]).toBe(`${GROUP_COLUMN_WIDTHS.favorite}px`);
  expect(tracks[1]).toMatch(/^minmax\(0(px)?,1fr\)$/);
  expect(columnWidths[0]).toBe(`${GROUP_COLUMN_WIDTHS.favorite}px`);
  expect(columnWidths[1]).toBe("");
  // 尾随列同宽同序（窄档投递列在两边一起消失，所以按父表实际列数比，不写死 3/4）。
  expect(tracks.slice(2)).toEqual(columnWidths.slice(2));
  expect(tracks).toHaveLength(columnWidths.length);
  // 格子数必须等于跟踪列数：多一个格子会落到隐式跟踪列上，右侧整体左移。
  expect(versionRow.children.length).toBe(tracks.length);
}

/** 版本行里每一格的语义标记（按 DOM 顺序），用于核对"格子顺序 == 跟踪列顺序"。 */
function versionCellMarkers(versionRow: HTMLElement): string[] {
  // 第二个值是实际的类名后缀：备注格叫 `resume-version-note-cell`，语义名仍是 note。
  const names: Array<[string, string]> = [
    ["favorite", "favorite"],
    ["leading", "leading"],
    ["note", "note-cell"],
    ["time", "time"],
    ["delivery", "delivery"],
    ["actions", "actions"],
  ];
  return [...versionRow.children].map((child) => {
    const hit = names.find(([, suffix]) => child.classList.contains(`resume-version-${suffix}`));
    return hit?.[0] ?? "unknown";
  });
}

describe("ResumeGroupedTable 版本行与组行逐列对齐", () => {
  it("宽档：尾随三列与父表同宽同序，投递占位占住父表投递列", () => {
    const { container } = renderTable({ expandedKeys: ["job:7"] });

    expectVersionTracksMatchTable(container);
    const versionRow = container.querySelector<HTMLElement>(".resume-version-row");
    if (!versionRow) throw new Error("expanded group must render version rows");
    expect(versionCellMarkers(versionRow)).toEqual([
      "favorite",
      "leading",
      "time",
      "delivery",
      "actions",
    ]);
  });

  it("窄档：投递列在父表与版本行一起消失，不留下 0 宽的跟踪列", () => {
    const restore = stubNarrow();
    try {
      const { container } = renderTable({ expandedKeys: ["job:7"] });

      // 留一个 0px 的空跟踪列不会"看不见"：它后面的格子会被挤到错误的跟踪列上，
      // 操作列因此整体左移（真机 940 视口实测 32px 的一部分）。
      expect(container.querySelector(".resume-version-delivery")).toBeNull();
      expectVersionTracksMatchTable(container);
    } finally {
      restore();
    }
  });

  it("宽档 ≥1366：备注列在父表与版本行同时出现，格子顺序一致", () => {
    const restore = stubNoteWide();
    try {
      const { container } = renderTable({ expandedKeys: ["job:7"] });

      expectVersionTracksMatchTable(container);
      const versionRow = container.querySelector<HTMLElement>(".resume-version-row");
      if (!versionRow) throw new Error("expanded group must render version rows");
      // 备注格从标题后的内联小字变成独立格（Q9）：顺序是 身份 → 备注 → 时间。
      expect(versionCellMarkers(versionRow)).toEqual([
        "favorite",
        "leading",
        "note",
        "time",
        "delivery",
        "actions",
      ]);
      expect(versionRow.querySelector(".resume-version-note-cell")?.textContent).toBe("follow-up");
    } finally {
      restore();
    }
  });
});
