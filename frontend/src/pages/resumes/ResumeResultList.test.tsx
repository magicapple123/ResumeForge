// SPDX-License-Identifier: Apache-2.0
/**
 * Q-06 回归：折叠视图的判定**只认页面下发的 `folded`**。
 *
 * 病根是 `ResumeResultList` 曾经自己拿「当前页的组」推一遍 `hasStackedGroup`：多版本组
 * 恰好都在第 1 页时，第 2 页只剩单版本组 → 判定翻转 → 同一份数据换了一张表（列、总数、
 * 页数全变一套）。这里钉住的是「当前页没有多版本组，但 folded=true 时仍必须是折叠表」。
 */
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BatchSelection } from "../../hooks/useBatchSelection";
import type { ResumeGroup } from "../../features/resume/list/resumeGroups";
import type { ResumeBrief } from "../../types";
import { DEFAULT_GROUP_SORT_STATE } from "../../utils/groupSort";
import { DEFAULT_RESUME_SORT_STATE } from "../../utils/resumeSort";
import ResumeResultList from "./ResumeResultList";

// 三个兄弟视图各打一个标记：本用例只关心"选中了哪一个"，不关心它内部怎么画表格。
vi.mock("./ResumeGroupedTable", () => ({
  default: () => <div data-testid="grouped-table" />,
}));
vi.mock("./ResumeTable", () => ({
  default: () => <div data-testid="flat-table" />,
}));
vi.mock("./ResumeCardList", () => ({
  default: () => <div data-testid="card-list" />,
}));

afterEach(cleanup);

const RESUME: ResumeBrief = {
  id: 8,
  title: "制造工程师岗位简历",
  job_id: 3,
  job_title: "制造工程师",
  company: "示例制造企业",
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
  created_at: "2026-08-20T02:00:00",
  updated_at: "2026-08-21T09:30:00",
};

/** 一个「单版本组」：第 2 页上真实会出现的那种行。 */
const SINGLE_VERSION_GROUP: ResumeGroup = {
  key: "resume:8",
  jobId: null,
  jobTitle: "",
  company: "",
  versions: [RESUME],
  latest: RESUME,
  latestUpdatedAt: "2026-08-21T09:30:00",
  versionCount: 1,
  deliveryCount: 0,
  favoriteCount: 0,
};

const IDLE_BATCH: BatchSelection<number> = {
  selecting: false,
  selectedIds: new Set<number>(),
  selectedCount: 0,
  isSelected: () => false,
  toggle: () => {},
  toggleAll: () => {},
  setSelected: () => {},
  selectPage: () => {},
  enterSelecting: () => {},
  exitSelecting: () => {},
};

type ResultListProps = ComponentProps<typeof ResumeResultList>;

/** 平铺表格要求的那一整套入参（本文件只关心视图选择，回调全是空实现）。 */
const BASE_PROPS: Omit<ResultListProps, "folded"> = {
  data: { items: [RESUME], total: 1 },
  loading: false,
  batch: IDLE_BATCH,
  pendingFavoriteIds: new Set<number>(),
  page: 2,
  setPage: () => {},
  pageSize: 10,
  setPageSize: () => {},
  toggleFavorite: async () => {},
  remove: async () => {},
  setPreviewId: () => {},
  setRenameTarget: () => {},
  setRenameValue: () => {},
  setNoteTarget: () => {},
  setNoteValue: () => {},
  setDiffBase: () => {},
  setDiffAgainstId: () => {},
  setDiffResult: () => {},
  sortState: DEFAULT_RESUME_SORT_STATE,
  onSortChange: () => {},
  navigate: () => {},
  batchActions: [],
  groupSortState: DEFAULT_GROUP_SORT_STATE,
  onGroupSortChange: () => {},
};

describe("ResumeResultList 的折叠判定只认 folded（Q-06）", () => {
  it("folded=true 且当前页全是单版本组时，仍然是折叠表", () => {
    render(
      <ResumeResultList
        {...BASE_PROPS}
        folded
        groups={[SINGLE_VERSION_GROUP]}
        totalGroups={11}
        resumeCount={25}
        expandedKeys={[]}
        setExpandedKeys={() => {}}
      />,
    );
    expect(screen.getByTestId("grouped-table")).toBeTruthy();
    expect(screen.queryByTestId("flat-table")).toBeNull();
  });

  it("folded=false 时退回平铺表（即使这一页碰巧有多版本组）", () => {
    const stacked: ResumeGroup = {
      ...SINGLE_VERSION_GROUP,
      versionCount: 2,
      versions: [RESUME, RESUME],
    };
    render(
      <ResumeResultList
        {...BASE_PROPS}
        folded={false}
        groups={[stacked]}
        totalGroups={1}
        resumeCount={2}
        expandedKeys={[]}
        setExpandedKeys={() => {}}
      />,
    );
    expect(screen.getByTestId("flat-table")).toBeTruthy();
    expect(screen.queryByTestId("grouped-table")).toBeNull();
  });

  it("folded=true 但调用方没接展开态时不渲染折叠表（原有两个守卫保留）", () => {
    render(<ResumeResultList {...BASE_PROPS} folded groups={[SINGLE_VERSION_GROUP]} />);
    expect(screen.getByTestId("flat-table")).toBeTruthy();
    expect(screen.queryByTestId("grouped-table")).toBeNull();
  });
});
