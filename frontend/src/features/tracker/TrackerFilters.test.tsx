// SPDX-License-Identifier: Apache-2.0
/**
 * 进度筛选条（015-05）接线：受控值回传、岗位标签显隐、隐藏采集开关。
 * 纯展示组件，状态归页面层；这里只守回调口径与可见文案（搜索提交在页面测试里覆盖）。
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { t } from "../../i18n";
import TrackerFilters from "./TrackerFilters";
import { DEFAULT_TRACK_SORT, type TrackSortState } from "./trackSort";

const base = {
  status: "",
  onStatusChange: vi.fn(),
  searchText: "",
  onSearchTextChange: vi.fn(),
  onSearch: vi.fn(),
  jobLabel: null as string | null,
  onClearJob: vi.fn(),
  hideCollectedJobs: false,
  onHideCollectedJobsChange: vi.fn(),
  sortState: DEFAULT_TRACK_SORT as TrackSortState,
  onSortChange: vi.fn(),
};

function renderFilters(overrides: Partial<typeof base> = {}) {
  return render(<TrackerFilters {...base} {...overrides} />);
}

describe("TrackerFilters", () => {
  it("搜索框回填受控关键词，输入回调变更文本", () => {
    renderFilters({ searchText: "前端" });
    const input = screen.getByPlaceholderText(t("trackerPage.filter.searchPlaceholder"));
    expect((input as HTMLInputElement).value).toBe("前端");

    fireEvent.change(input, { target: { value: "后端" } });
    expect(base.onSearchTextChange).toHaveBeenCalledWith("后端");
  });

  it("岗位标签：无标签时不渲染，有标签时显示且可清除", () => {
    const jobLabel = "后端开发实习生 · 示例科技";
    renderFilters();
    expect(
      screen.queryByRole("button", { name: t("trackerPage.action.clearJobFilter") }),
    ).toBeNull();

    renderFilters({ jobLabel });
    expect(document.querySelector(".tracker-job-filter-tag")?.textContent).toContain(jobLabel);
    fireEvent.click(screen.getByRole("button", { name: t("trackerPage.action.clearJobFilter") }));
    expect(base.onClearJob).toHaveBeenCalled();
  });

  it("隐藏采集开关：勾选回调布尔值", () => {
    renderFilters();
    const checkbox = screen.getByRole("checkbox", {
      name: t("trackerPage.filter.hideCollectedJobs"),
    });
    expect((checkbox as HTMLInputElement).checked).toBe(false);
    fireEvent.click(checkbox);
    expect(base.onHideCollectedJobsChange).toHaveBeenCalledWith(true);
  });

  it("状态下拉存在并带出无障碍标签", () => {
    renderFilters({ status: "applied" });
    expect(
      screen.getByRole("combobox", {
        name: t("trackerPage.filter.statusAria"),
      }),
    ).toBeInTheDocument();
  });
});
