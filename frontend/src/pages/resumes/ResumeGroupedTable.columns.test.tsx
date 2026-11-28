// SPDX-License-Identifier: Apache-2.0
/**
 * #05 守卫：**展开/收起不得重建列定义**（2026-11-27）。
 *
 * 根因回顾：`buildGroupedColumns` 的入参里曾经带着 `isExpanded` / `toggleGroup`，
 * 它们闭包着 `expandedKeys`；`useBatchSelection` 又每次渲染返回新对象。于是任何一次
 * 页面重渲染都会让 `columns` 换引用，antd 收到新列定义就重建整张表——实测展开 A、
 * 再展开 B 时整页抽动、横向滚动位置被重置。
 *
 * 这条用例把 `buildGroupedColumns` 换成计数 spy，然后做**用户真正会做的事**：
 *
 * 1. 点开第一组的展开箭头 → 版本行出现，列构造函数**没有被再调用**；
 * 2. 再点一次收起 → 依旧只调用过一次；
 * 3. 收藏请求在飞（`pendingFavoriteIds`）、选中集合变化（`batch.selectedIds`）、
 *    切多选（`batch.selecting`）——这些都只影响行内容，不改变列结构，同样不许触发重建。
 *
 * 反证（交付时手工做过一次）：把 `ResumeGroupedTable` 的 `columns` 改成每次渲染直接
 * 调用 `buildGroupedColumns`（去掉 useMemo），本用例立刻变红，报"调用次数 2/3"；
 * 把 `batch.selecting` 放回 `columns` 依赖里，切多选那一步同样变红。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import type { ResumeBrief } from "../../types";
import { DEFAULT_GROUP_SORT_STATE } from "../../utils/groupSort";
import { groupResumes } from "../../features/resume/list/resumeGroups";
import ResumeGroupedTable from "./ResumeGroupedTable";

/**
 * 列构造函数的调用计数。`vi.hoisted` 是为了让它先于模块工厂求值——`vi.mock` 会被
 * 提升到 import 之前，闭包里引用普通的顶层变量会报"未初始化"。
 */
const buildSpy = vi.hoisted(() => vi.fn());

vi.mock("./resumeGroupedColumns", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./resumeGroupedColumns")>();
  return {
    ...actual,
    buildGroupedColumns: (args: Parameters<typeof actual.buildGroupedColumns>[0]) => {
      buildSpy();
      return actual.buildGroupedColumns(args);
    },
  };
});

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

/** 两个多版本岗位（各 2 版）：页面会走折叠视图，且能"展开 A → 展开 B"。 */
function stackedGroups() {
  return groupResumes([
    resume({ id: 11, job_id: 7, job_title: "frontend", updated_at: "2026-11-10T08:00:00" }),
    resume({ id: 12, job_id: 7, job_title: "frontend", updated_at: "2026-11-09T08:00:00" }),
    resume({ id: 21, job_id: 9, job_title: "backend", updated_at: "2026-11-11T08:00:00" }),
    resume({ id: 22, job_id: 9, job_title: "backend", updated_at: "2026-11-08T08:00:00" }),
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
/**
 * 与真实页面同口径：收藏 / 删除回调由页面 `useCallback` 持有，跨渲染引用稳定。
 * 这里如果在 JSX 里现写 `vi.fn()`，每次渲染都会换引用，`deps` 跟着换——测的就不是
 * "展开是否重建列定义"，而是"测试替身会不会换"。
 */
const toggleFavorite = vi.fn();
const remove = vi.fn();

interface HarnessProps {
  /** 收藏请求在飞的那些条（只影响行内星标禁用，不影响列结构）。 */
  pendingFavoriteIds?: ReadonlySet<number>;
  /** 已选集合（只影响组行三态，不影响列结构）。 */
  selectedIds?: ReadonlySet<number>;
  /** 多选态：只应让动作格/星标停用，不能重建列定义。 */
  selecting?: boolean;
}

/** 受控外壳：展开状态由页面持有（这里用 useState 模拟），与真实页面同构。 */
function Harness({
  pendingFavoriteIds = new Set<number>(),
  selectedIds = new Set<number>(),
  selecting = false,
}: HarnessProps) {
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const groups = stackedGroups();
  const batch: BatchSelection<number> = { ...IDLE_BATCH, selectedIds, selecting };
  return (
    <AntdApp>
      <ResumeGroupedTable
        groups={groups}
        totalGroups={groups.length}
        resumeCount={4}
        loading={false}
        batch={batch}
        pendingFavoriteIds={pendingFavoriteIds}
        page={1}
        setPage={noop}
        pageSize={10}
        setPageSize={noop}
        toggleFavorite={toggleFavorite}
        remove={remove}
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
        expandedKeys={expandedKeys}
        setExpandedKeys={setExpandedKeys}
      />
    </AntdApp>
  );
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("ResumeGroupedTable 列定义稳定性（#05）", () => {
  it("展开 A → 展开 B → 收起 A：列构造函数始终只调用一次", () => {
    buildSpy.mockClear();
    const { container } = render(<Harness />);
    // 首次渲染必然会构造一次列表；之后任何一次展开/收起都不该再构造。
    expect(buildSpy).toHaveBeenCalledTimes(1);

    const expandButtons = () => container.querySelectorAll<HTMLButtonElement>(".rf-group-expand");
    expect(expandButtons()).toHaveLength(2);

    fireEvent.click(expandButtons()[0]);
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(2);
    expect(buildSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(expandButtons()[1]);
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(4);
    expect(buildSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(expandButtons()[0]);
    expect(buildSpy).toHaveBeenCalledTimes(1);
  });

  it("收藏在飞与切多选都不重建列定义；在飞版本星标标 aria-busy，多选态版本星标禁用；多版本组行是只读徽标", () => {
    buildSpy.mockClear();
    const { container, rerender } = render(<Harness />);
    expect(buildSpy).toHaveBeenCalledTimes(1);

    // L-04：折叠态多版本组行收藏格是只读聚合徽标，没有可点按钮。
    expect(container.querySelectorAll(".rf-favorite-cell button")).toHaveLength(0);
    expect(container.querySelectorAll(".rf-group-favorite-badge")).toHaveLength(2);

    // 展开第一组：版本行出现，版本行星标才是唯一写入口。
    fireEvent.click(container.querySelector<HTMLElement>(".rf-group-expand")!);
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(2);

    // 收藏请求在飞：页面把 pendingIds 传下来（`#04` 的乐观更新路径）。
    rerender(<Harness pendingFavoriteIds={new Set([11])} />);
    expect(buildSpy).toHaveBeenCalledTimes(1);
    const stars = [
      ...container.querySelectorAll<HTMLButtonElement>(".resume-version-favorite button"),
    ];
    expect(stars).toHaveLength(2);
    // L-03：在飞只标 aria-busy、不禁用（重复点击由在飞集合拦截）；金星不再金→灰→金。
    expect(stars.filter((star) => star.getAttribute("aria-busy") === "true")).toHaveLength(1);
    expect(stars.every((star) => !star.disabled)).toBe(true);

    // 勾选集合变化：组行三态要重算，但列结构没变。
    rerender(<Harness pendingFavoriteIds={new Set([11])} selectedIds={new Set([11, 12])} />);
    expect(buildSpy).toHaveBeenCalledTimes(1);

    // 切多选：只让动作格/星标停用；列定义必须还是同一份（#6 的整表重建就断在这里）。
    rerender(
      <Harness pendingFavoriteIds={new Set([11])} selectedIds={new Set([11, 12])} selecting />,
    );
    expect(buildSpy).toHaveBeenCalledTimes(1);
    const selectingStars = [
      ...container.querySelectorAll<HTMLButtonElement>(".resume-version-favorite button"),
    ];
    expect(selectingStars.every((star) => star.disabled)).toBe(true);

    // 表格仍然正常渲染（不是"因为没重建所以空白"）。
    expect(container.querySelectorAll("tbody tr[data-row-key]").length).toBeGreaterThan(0);
  });

  it("多选只在最左插一列；数据列顺序不变（收藏是第一列、身份列第二）", () => {
    const { container, rerender } = render(<Harness />);
    const headers = () => [...container.querySelectorAll<HTMLElement>(".ant-table-thead th")];
    const idleHeaders = headers();
    expect(idleHeaders[0]?.textContent).toContain(t("resumes.list.column.favorite"));
    expect(idleHeaders[1]?.textContent).toContain(t("resumesPage.list.column.titleJob"));

    // 切多选：antd 在**最左**插一列勾选框，原有数据列整体右移 40px（已知代价）。
    // 收藏列在数据列里的位置不变（仍是第一列），否则横向对照会整体错位。
    rerender(<Harness selecting />);
    const selectingHeaders = headers();
    expect(selectingHeaders.length).toBe(idleHeaders.length + 1);
    expect(selectingHeaders[1]?.textContent).toContain(t("resumes.list.column.favorite"));
    expect(selectingHeaders[2]?.textContent).toContain(t("resumesPage.list.column.titleJob"));
  });
});
