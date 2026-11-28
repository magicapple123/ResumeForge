// SPDX-License-Identifier: Apache-2.0
/**
 * 展开区三态守卫（L-03，2026-11-28）。
 *
 * 背景：收藏星标乐观更新会让 `dataSource` 换引用、antd 重建展开行；若区域节点仍挂着
 * 入场动画，`rf-group-versions-in` 就会从 0fr 重播，展开区塌陷再回弹。修复把区域分成
 * `open` / `settled` / `closed` 三态：只有用户刚点开的那一组跑入场，早已展开的组静态
 * 钉在 1fr。
 *
 * 三条：
 * 1. 首屏从 localStorage 恢复的展开组直接是 `settled`（不在 enteringKeys 里），不集体播一次；
 * 2. 用户点开一组 → `open`，入场时长兜底到期后转 `settled`；
 * 3. 重渲染（模拟收藏 `patchResume` 换 dataSource）后 `settled` 保持不变，不回 `open`。
 *
 * jsdom 不真正跑 CSS 动画，这里守的是状态机；"重播动画 = 位移"的实机度量由 Playwright 探针
 * 采样（600ms 内高度恒为 H₀±1px、`animationstart` 计数 0）。
 */
import { App as AntdApp } from "antd";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import type { ResumeBrief } from "../../types";
import { DEFAULT_GROUP_SORT_STATE } from "../../utils/groupSort";
import { groupResumes } from "../../features/resume/list/resumeGroups";
import ResumeGroupedTable from "./ResumeGroupedTable";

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

function Harness({ expandedKeys = [] as string[] }) {
  const [expanded, setExpanded] = useState<string[]>(expandedKeys);
  return (
    <AntdApp>
      <ResumeGroupedTable
        groups={stackedGroups()}
        totalGroups={2}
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
        expandedKeys={expanded}
        setExpandedKeys={setExpanded}
      />
    </AntdApp>
  );
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

function regionStateOf(container: HTMLElement, rowKey: string): string | null {
  const region = container.querySelector<HTMLElement>(
    `#rf-group-versions-${rowKey.replace(":", "-")}`,
  );
  return region?.getAttribute("data-state") ?? null;
}

describe("ResumeGroupedTable 展开区三态（L-03）", () => {
  it("首屏恢复的展开组是 settled：不挂入场动画，也不回 open", () => {
    const { container } = render(<Harness expandedKeys={["job:7"]} />);

    expect(regionStateOf(container, "job:7")).toBe("settled");
    // 版本行仍正常挂在展开行里。
    expect(container.querySelectorAll(".resume-version-row")).toHaveLength(2);
  });

  it("用户点开一组：先 open 跑入场，兜底到期后转 settled", async () => {
    const { container } = render(<Harness />);
    const expandButton = container.querySelector<HTMLButtonElement>(".rf-group-expand");
    if (!expandButton) throw new Error("expand button not found");

    fireEvent.click(expandButton);
    // 刚点开：跑入场动画。
    expect(regionStateOf(container, "job:7")).toBe("open");

    // EXPAND_FALLBACK_MS（240+60ms）之后转 settled。
    await waitFor(() => expect(regionStateOf(container, "job:7")).toBe("settled"), {
      timeout: 1000,
    });
  });

  it("settled 后重渲染（收藏 patchResume 换 dataSource）状态不回退", () => {
    const { container, rerender } = render(<Harness expandedKeys={["job:7"]} />);
    expect(regionStateOf(container, "job:7")).toBe("settled");

    // 模拟收藏乐观更新：父级重算分组、dataSource 换新引用，区域状态必须仍是 settled。
    rerender(<Harness expandedKeys={["job:7"]} />);
    expect(regionStateOf(container, "job:7")).toBe("settled");
  });
});
